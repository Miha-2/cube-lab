@group(0) @binding(0) var linearSampler: sampler;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var scene: texture_2d<f32>;

@group(0) @binding(3) var<uniform> sprint: f32;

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
    let glow = textureSampleLevel(source, linearSampler, input.uv, 0.0).rgb;
    let offset = input.uv - vec2f(0.5);
    var color = pixel.rgb;
    // Short radial streaks at the periphery, leaving the reticle and clues sharp.
    let amount = sprint * smoothstep(0.045, 0.32, dot(offset, offset));
    if (amount > 0.0) {
        let step = offset * amount * 0.003;
        let near = sampleScene(input.uv - step) + sampleScene(input.uv + step);
        let far = sampleScene(input.uv - 2.0 * step) + sampleScene(input.uv + 2.0 * step);
        color = mix(color, (near * 2.0 + far) / 6.0, 0.63 * amount);
    }
    color += glow * bloomStrength;
    // Tone map the combined light once, preserving RGB ratios.
    let peak = max(color.r, max(color.g, color.b));
    // Fade toward the corners after tone mapping, keeping the centre clear.
    let vignette = 1.0 - vignetteStrength * smoothstep(0.08, 0.5, dot(offset, offset));
    return vec4f(color / (1.0 + peak) * vignette, pixel.a);
}
