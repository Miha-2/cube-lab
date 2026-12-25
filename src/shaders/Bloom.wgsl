@group(0) @binding(0) var linearSampler: sampler;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var scene: texture_2d<f32>;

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
    let pixel = textureLoad(scene, vec2i(input.position.xy), 0);
    let glow = textureSampleLevel(source, linearSampler, input.uv, 0.0).rgb;
    let color = pixel.rgb + glow * bloomStrength;
    // Tone map the combined light once, preserving RGB ratios.
    let peak = max(color.r, max(color.g, color.b));
    // Fade toward the corners after tone mapping, keeping the centre clear.
    let offset = input.uv - vec2f(0.5);
    let vignette = 1.0 - vignetteStrength * smoothstep(0.08, 0.5, dot(offset, offset));
    return vec4f(color / (1.0 + peak) * vignette, pixel.a);
}
