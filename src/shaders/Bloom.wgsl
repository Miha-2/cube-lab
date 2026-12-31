@group(0) @binding(0) var linearSampler: sampler;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var scene: texture_2d<f32>;

struct ViewSettings {
    inverseScale: vec2f,
    blurAmount: f32,
    ssao: f32,
    bloom: f32,
    vignette: f32,
}
@group(0) @binding(3) var<uniform> view: ViewSettings;
@group(0) @binding(4) var ambient: texture_2d<f32>;

const bloomStrength = 0.28;
const vignetteStrength = 0.07;

struct ScreenVertex {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
}

@vertex
fn fullscreen(@builtin(vertex_index) index: u32) -> ScreenVertex {
    let uv = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
    return ScreenVertex(vec4f(uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), uv);
}

fn viewPoint(pixel: vec2i, dimensions: vec2i) -> vec3f {
    let p = clamp(pixel, vec2i(0), dimensions - 1);
    let uv = (vec2f(p) + 0.5) / vec2f(dimensions);
    let depth = textureLoad(scene, p, 0).a;
    return vec3f((uv * 2.0 - 1.0) * view.inverseScale, -1.0) * depth;
}

// Pick the nearer neighbour on each axis to avoid spanning depth discontinuities.
fn shorter(a: vec3f, b: vec3f) -> vec3f {
    return select(a, b, dot(b,b) < dot(a,a));
}

@fragment
fn occlusion(input: ScreenVertex) -> @location(0) f32 {
    let size = vec2i(textureDimensions(scene));
    let p = vec2i(input.uv * vec2f(size));
    let center = viewPoint(p, size);
    // A three-pixel baseline suppresses half-float depth quantisation on flat walls.
    let dx = shorter(viewPoint(p + vec2i(3,0), size) - center, center - viewPoint(p - vec2i(3,0), size));
    let dy = shorter(viewPoint(p + vec2i(0,3), size) - center, center - viewPoint(p - vec2i(0,3), size));
    let n = cross(dx, dy);
    let normal = n * inverseSqrt(max(1e-18, dot(n,n)));
    // Project a 45 cm sampling radius into pixels. Rotate the spiral between pixels.
    let radius = clamp(0.45 * f32(size.y) / (-2.0 * center.z * view.inverseScale.y), 3.0, 76.0);
    let angle = 6.283185 * fract(52.982 * fract(dot(input.position.xy, vec2f(0.06711, 0.00584))));
    var direction = vec2f(cos(angle), sin(angle));
    var sum = 0.0;
    for (var i = 0; i < 12; i++) {
        let scale = (f32(i) + 1.0) / 12.0;
        let delta = viewPoint(p + vec2i(round(direction * radius * scale)), size) - center;
        let distance = max(0.001, length(delta));
        let facing = max(0.0, (dot(normal, delta) + center.z * 0.001) / distance - 0.085);
        sum += facing * (1.0 - smoothstep(0.08, 0.45, distance));
        direction = mat2x2f(-0.73737, 0.67549, -0.67549, -0.73737) * direction;
    }
    return 1.0 - min(0.52, 2.4 * sum / 12.0);
}

// Pair adjacent Gaussian weights in a single linearly filtered sample.
fn blur(uv: vec2f, step: vec2f) -> vec4f {
    var sum = textureSampleLevel(source, linearSampler, uv, 0.0).rgb * 0.137;
    let offsets = array(1.458, 3.404, 5.351);
    let weights = array(0.2393, 0.1394, 0.0528);
    for (var i = 0u; i < 3u; i++) {
        let delta = step * offsets[i];
        let a = textureSampleLevel(source, linearSampler, uv - delta, 0.0).rgb;
        let b = textureSampleLevel(source, linearSampler, uv + delta, 0.0).rgb;
        sum += (a + b) * weights[i];
    }
    return vec4f(sum, 1.0);
}

@fragment
fn blurHorizontal(input: ScreenVertex) -> @location(0) vec4f {
    // Downsample the full-size emission attachment while blurring in half-size texels.
    return blur(input.uv, vec2f(2.0 / f32(textureDimensions(source).x), 0.0));
}

@fragment
fn blurVertical(input: ScreenVertex) -> @location(0) vec4f {
    return blur(input.uv, vec2f(0.0, 1.0 / f32(textureDimensions(source).y)));
}

@fragment
fn composite(input: ScreenVertex) -> @location(0) vec4f {
    return finishFrame(input, textureLoad(scene, vec2i(input.position.xy), 0));
}

@fragment
fn compositeFXAA(input: ScreenVertex) -> @location(0) vec4f {
    let pixel = textureLoad(scene, vec2i(input.position.xy), 0);
    return finishFrame(input, vec4f(fxaa(input.uv, pixel.rgb), pixel.a));
}

// Estimate perceived brightness after tone mapping so HDR lights do not dominate edge detection.
fn luma(rgb: vec3f) -> f32 {
    let peak = max(rgb.r, max(rgb.g, rgb.b));
    return sqrt(dot(rgb, vec3f(0.299, 0.587, 0.114)) / (1.0 + peak));
}

fn sampleScene(uv: vec2f) -> vec3f {
    return textureSampleLevel(scene, linearSampler, uv, 0.0).rgb;
}

fn fxaa(uv: vec2f, center: vec3f) -> vec3f {
    let texel = 1.0 / vec2f(textureDimensions(scene));
    // Sample at pixel corners so a thin stroke contributes to the edge direction.
    let nw = luma(sampleScene(uv + texel * vec2f(-0.5, -0.5)));
    let ne = luma(sampleScene(uv + texel * vec2f( 0.5, -0.5)));
    let sw = luma(sampleScene(uv + texel * vec2f(-0.5,  0.5)));
    let se = luma(sampleScene(uv + texel * vec2f( 0.5,  0.5)));
    let mid = luma(center);
    let low = min(mid, min(min(nw, ne), min(sw, se)));
    let high = max(mid, max(max(nw, ne), max(sw, se)));
    if (high - low < max(0.03125, high * 0.125)) {
        return center;
    }

    // Limit the span to two pixels on either side to preserve small lettering.
    let direction = vec2f((sw + se) - (nw + ne), (nw + sw) - (ne + se));
    let reduction = max((nw + ne + sw + se) / 32.0, 1.0 / 128.0);
    let span = direction / (min(abs(direction.x), abs(direction.y)) + reduction);
    let step = clamp(span, vec2f(-4), vec2f(4)) * texel;
    let inner = 0.5 * (sampleScene(uv - step / 6.0) + sampleScene(uv + step / 6.0));
    let wide = 0.5 * inner + 0.25 * (sampleScene(uv - step * 0.5) + sampleScene(uv + step * 0.5));
    // Reject samples that cross into a different brightness range, e.g. around thin digits.
    let brightness = luma(wide);
    let filtered = select(wide, inner, brightness < low || brightness > high);
    return mix(center, filtered, 0.7);
}

fn finishFrame(input: ScreenVertex, pixel: vec4f) -> vec4f {
    var glow = vec3f(0.0);
    if (view.bloom > 0.0) { glow = textureSampleLevel(source, linearSampler, input.uv, 0.0).rgb; }
    let offset = input.uv - vec2f(0.5);
    var ao = 1.0;
    if (view.ssao > 0.0) {
        let halfTexel = 0.5 / vec2f(textureDimensions(ambient));
        ao = 0.25 * (textureSampleLevel(ambient, linearSampler, input.uv + halfTexel, 0.0).r
            + textureSampleLevel(ambient, linearSampler, input.uv - halfTexel, 0.0).r
            + textureSampleLevel(ambient, linearSampler, input.uv + vec2f(halfTexel.x, -halfTexel.y), 0.0).r
            + textureSampleLevel(ambient, linearSampler, input.uv + vec2f(-halfTexel.x, halfTexel.y), 0.0).r);
    }
    var color = pixel.rgb;
    // Short radial streaks at the periphery, leaving the reticle and clues sharp.
    let amount = view.blurAmount * smoothstep(0.018, 0.24, dot(offset, offset));
    if (amount > 0.0) {
        let step = offset * amount * 0.006;
        var streak = vec3f(0.0);
        for (var i = 1; i <= 5; i++) {
            let delta = f32(i) * step;
            streak += sampleScene(input.uv - delta) + sampleScene(input.uv + delta);
        }
        color = mix(color, streak * 0.1, 0.84 * amount);
    }
    // Preserve bright displays, laser cores and their bloom.
    let lit = smoothstep(0.25, 1.0, max(color.r, max(color.g, color.b)));
    color = color * mix(ao, 1.0, lit) + glow * bloomStrength;
    // Tone map the combined light once, preserving RGB ratios.
    let peak = max(color.r, max(color.g, color.b));
    // Fade toward the corners after tone mapping, keeping the centre clear.
    let vignette = 1.0 - view.vignette * vignetteStrength * smoothstep(0.08, 0.5, dot(offset, offset));
    return vec4f(color / (1.0 + peak) * vignette, 1.0);
}
