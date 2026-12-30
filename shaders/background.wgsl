// Anime UI background compositor — manual crop UV transform + single-fetch hardware bilinear.
// Uniforms:
//   p0 = [dim, glow, brightness, blur]
//   p1 = reserved
//   p2 = [zoom, panX, panY, fitMode (0=cover, 1=fit, 2=stretch)]
//   p3 = [imgW, imgH, windowAspect (0 = use layer_size), unused]

fn sample_source_uv(src_uv: vec2<f32>) -> vec4<f32> {
    let slot = u_rune.tex[0];
    if (slot.atlas_uv.z <= 0.0 || slot.atlas_uv.w <= 0.0) {
        return vec4<f32>(0.23, 0.15, 0.33, 1.0);
    }
    let clamped_uv = clamp(src_uv, vec2<f32>(0.0005), vec2<f32>(0.9995));
    let tex_dim = vec2<f32>(textureDimensions(t_tex0, 0));
    let slot_size = max(slot.atlas_uv.zw, vec2<f32>(1.0));
    let tex_aspect = tex_dim.x / max(tex_dim.y, 1.0);
    let slot_aspect = slot_size.x / max(slot_size.y, 1.0);
    let full_page = slot.atlas_uv.x < 0.5 && slot.atlas_uv.y < 0.5
        && abs(tex_aspect - slot_aspect) < 0.01
        && tex_dim.x > slot_size.x + 0.5 && tex_dim.y > slot_size.y + 0.5;
    let lo = select(slot.atlas_uv.xy, vec2<f32>(0.0), full_page);
    let span = select(slot_size, tex_dim, full_page);
    let hi = max(lo + span - vec2<f32>(1.0), lo);
    let px = lo + clamped_uv * span;
    let sample_uv = clamp(px, lo + vec2<f32>(0.5), hi + vec2<f32>(0.5)) / tex_dim;
    let c = textureSampleLevel(t_tex0, s_src, sample_uv, 0.0);

    let premult = (slot.flags & 1u) != 0u;
    let a = clamp(c.a, 0.0, 1.0);
    var lin = select(c.rgb, c.rgb / max(a, 0.00001), premult && a > 0.0);
    if ((slot.flags & 8u) != 0u) {
        lin = rune_p3_to_srgb_linear(lin);
    }
    return vec4<f32>(rune_linear_to_srgb(lin), a);
}

// Returns (src_u, src_v, shade_multiplier)
fn crop_uv(uv: vec2<f32>) -> vec3<f32> {
    let p2 = u_rune.params[2];
    let p3 = u_rune.params[3];
    let zoom = max(p2.x, 0.01);
    let pan_x = clamp(p2.y, 0.0, 1.0);
    let pan_y = clamp(p2.z, 0.0, 1.0);
    let fit_mode = p2.w;

    let tex_size = u_rune.tex[0].atlas_uv.zw;
    let img_size = select(max(p3.xy, vec2<f32>(1.0)), tex_size, all(tex_size > vec2<f32>(0.0)));
    let a_i = img_size.x / img_size.y;
    let a_w = max(u_rune.layer_size.x, 1.0) / max(u_rune.layer_size.y, 1.0);

    if (fit_mode < 0.5) {
        // cover: aspect-preserving cover, scaled by zoom, positioned by pan
        let fw = min(1.0, a_w / a_i) / zoom;
        let fh = min(1.0, a_i / a_w) / zoom;
        let ox = pan_x * max(0.0, 1.0 - fw);
        let oy = pan_y * max(0.0, 1.0 - fh);
        return vec3<f32>(ox + uv.x * fw, oy + uv.y * fh, 1.0);
    }
    if (fit_mode > 1.5) {
        // stretch: full image stretched into window, then zoom/pan applied
        let fw = min(1.0, 1.0 / zoom);
        let fh = min(1.0, 1.0 / zoom);
        let ox = pan_x * max(0.0, 1.0 - fw);
        let oy = pan_y * max(0.0, 1.0 - fh);
        return vec3<f32>(ox + uv.x * fw, oy + uv.y * fh, 1.0);
    }
    // Fit the source aspect inside the viewport; darken the extended edges.
    let cw = min(1.0, a_i / a_w);
    let ch = min(1.0, a_w / a_i);
    let fw = min(1.0, 1.0 / zoom);
    let fh = min(1.0, 1.0 / zoom);
    let ox = pan_x * max(0.0, 1.0 - fw);
    let oy = pan_y * max(0.0, 1.0 - fh);
    let lx = (uv.x - (1.0 - cw) * 0.5) / max(cw, 0.001);
    let ly = (uv.y - (1.0 - ch) * 0.5) / max(ch, 0.001);
    let inside = lx >= 0.0 && lx <= 1.0 && ly >= 0.0 && ly <= 1.0;
    let shade = select(0.42, 1.0, inside);
    return vec3<f32>(ox + clamp(lx, 0.0, 1.0) * fw, oy + clamp(ly, 0.0, 1.0) * fh, shade);
}

@fragment
fn fs_main(in: RuneShaderIn) -> @location(0) vec4<f32> {
    let p0 = u_rune.params[0];
    let dim = clamp(p0.x, 0.0, 1.0);
    let glow = clamp(p0.y, 0.0, 1.0);
    let brightness = clamp(p0.z, 0.0, 1.0);
    let blur = clamp(p0.w, 0.0, 1.0);

    let ui = rune_sample_srgb(in.uv);

    let c0 = crop_uv(in.uv);
    var image = sample_source_uv(c0.xy).rgb * c0.z;
    if (blur > 0.01) {
        let r = blur * 0.006;
        let ca = crop_uv(in.uv + vec2<f32>(r, 0.0));
        let cb = crop_uv(in.uv - vec2<f32>(r, 0.0));
        let cc = crop_uv(in.uv + vec2<f32>(0.0, r));
        let cd = crop_uv(in.uv - vec2<f32>(0.0, r));
        image = (image + sample_source_uv(ca.xy).rgb * ca.z + sample_source_uv(cb.xy).rgb * cb.z
            + sample_source_uv(cc.xy).rgb * cc.z + sample_source_uv(cd.xy).rgb * cd.z) * 0.2;
    }

    let centered = in.uv * 2.0 - vec2<f32>(1.0);
    let vignette = clamp(1.0 - dot(centered, centered) * 0.22, 0.0, 1.0);
    var background = image * (0.55 + brightness * 0.7) * (1.0 - dim * 0.75) * vignette;
    background += vec3<f32>(0.02, 0.024, 0.048) * glow;

    let top_shade = 1.0 - 0.48 * (1.0 - smoothstep(0.0, 0.075, in.uv.y));
    let bot_shade = 1.0 - 0.26 * smoothstep(0.88, 1.0, in.uv.y);
    background = background * top_shade * bot_shade;

    let lum = dot(ui.rgb, vec3<f32>(0.299, 0.587, 0.114));
    let wash = 0.58 * (1.0 - smoothstep(0.12, 0.30, lum)) * (1.0 - dim * 0.35);
    let ui_mix = clamp(ui.a, 0.0, 1.0) * (1.0 - wash);
    let mixed = mix(background, ui.rgb, ui_mix);
    return rune_from_srgb(vec4<f32>(mixed, 1.0));
}
