struct VertexInput {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) tangent: vec3f,
}

struct ImpactVertex {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
    @location(1) light: vec3f,
}

// Face the camera at the world-space contact point, testing depth against the room.
@vertex
fn impactVertex(@location(0) hit: vec4f, @builtin(vertex_index) vertexId: u32) -> ImpactVertex {
    let corners = array(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1),
                        vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1));
    let uv = corners[vertexId % 6u];
    let center = camera.view * vec4f(hit.xyz, 1.0);
    if (hit.w < 0.0) {
        let glow = hit.w < -1.0;
        let fade = clamp(-hit.w, 0.0, 1.0);
        let radius = select(0.019 * fade, 0.078, glow);
        let color = select(vec3f(5.0, 1.8, 0.36) * fade, vec3f(3.0, 0.32, 0.055), glow);
        let clip = camera.projection * (center + vec4f(uv * radius, 0.0, 0.0));
        return ImpactVertex(clip, uv, color);
    }
    let spark = f32(vertexId / 6u);
    let age = hit.w;
    let fade = 1.0 - age;
    var offset = uv * (0.32 - 0.18 * age);
    var light = vec3f(1.0, 0.025, 0.008) * (3.0 * exp(-age * 8.0));

    if (spark > 0.0) {
        let angle = spark * 2.4 + 0.4;
        let direction = vec2f(cos(angle), sin(angle));
        let speed = 0.34 + 0.25 * fract(spark * 0.618);
        let distance = 0.075 + speed * age * (2.0 - age);
        offset = direction * (distance + uv.x * 0.105 * fade)
            + vec2f(-direction.y, direction.x) * uv.y * 0.018 * fade;
        offset.y -= 0.27 * age * age;
        light = vec3f(1.0, 0.06 + 0.35 * fade, 0.035) * (2.2 * fade);
    }

    return ImpactVertex(camera.projection * (center + vec4f(offset, 0.0, 0.0)), uv, light);
}

fn impactColor(input: ImpactVertex) -> vec4f {
    let intensity = max(0.0, 1.0 - dot(input.uv, input.uv));
    return vec4f(input.light * intensity * intensity, 0.0);
}

@fragment
fn impactHDR(input: ImpactVertex) -> FragmentOutput {
    let color = impactColor(input);
    return FragmentOutput(color, color);
}

@fragment
fn impactDirect(input: ImpactVertex) -> @location(0) vec4f {
    return impactColor(input);
}

struct SkinnedVertexInput {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) tangent: vec3f,
    @location(4) joints: vec4u,
    @location(5) weights: vec4f
}

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
    @location(1) worldPosition: vec3f,
    @location(2) worldNormal: vec3f,
    @location(3) clipDistance: f32,
    @location(4) worldTangent: vec3f,
    @location(5) beamDistance: f32,
    @location(6) fadeDepth: f32,
}

struct Camera {
    view: mat4x4f,
    projection: mat4x4f,
    worldPosition: vec3f,
    seconds: f32,
}

struct Model {
    matrix: mat4x4f,
    normalMatrix: mat4x4f,
    clipPlane: vec4f,
    beamHalfLength: f32,
    fadeFromZ: f32,
    fadeEnabled: f32,
}

struct Light {
    vectorIntensity: vec4f,
    colorInvRangeSquared: vec4f,
}

struct Material {
    baseColorFactor: vec4f,
    emission: vec3f,
    environmentStrength: f32,
    texturedEmission: f32,
}

struct RoomBounds {
    low: vec3f,
    high: vec3f,
}

@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<storage, read> lights: array<Light>;
@group(0) @binding(2) var environmentMap: texture_cube_array<f32>;
@group(0) @binding(3) var environmentSampler: sampler;
@group(0) @binding(4) var<storage, read> roomBounds: array<RoomBounds>;
@group(0) @binding(5) var<uniform> lightProjection: mat4x4f;
@group(0) @binding(6) var shadowDepth: texture_depth_2d;
@group(0) @binding(7) var shadowSampler: sampler_comparison;
struct Effects {
    shadows: u32,
    fog: u32,
    reflections: u32,
    normalMapping: u32,
    parallax: u32,
    laserEffects: u32,
}
@group(0) @binding(8) var<uniform> effects: Effects;
@group(1) @binding(0) var<uniform> model: Model;
@group(2) @binding(0) var<uniform> material: Material;
@group(2) @binding(1) var baseTexture: texture_2d<f32>;
@group(2) @binding(2) var textureSampler: sampler;
@group(2) @binding(3) var normalTexture: texture_2d<f32>;
@group(3) @binding(0) var<storage, read> jointMatrices: array<mat4x4f>;

@vertex
fn shadowVertex(@location(0) position: vec3f) -> @builtin(position) vec4f {
    return lightProjection * model.matrix * vec4f(position, 1.0);
}

fn visibility(position: vec3f, normal: vec3f) -> f32 {
    let clip = lightProjection * vec4f(position + 0.012 * normal, 1.0);
    if (clip.z <= 0.0 || clip.z >= 1.0 || any(abs(clip.xy) >= vec2f(1.0))) { return 1.0; }
    let uv = clip.xy * vec2f(0.5, -0.5) + 0.5;
    let texel = 1.0 / vec2f(textureDimensions(shadowDepth));
    // Nine bilinear comparisons soften the edge of the shadow.
    var sum = 0.0;
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let delta = vec2f(f32(x), f32(y)) * texel;
            sum += textureSampleCompareLevel(shadowDepth, shadowSampler, uv + delta, clip.z - 0.00015);
        }
    }
    return sum / 9.0;
}

fn makeVertexOutput(localPosition: vec4f, localNormal: vec3f, tangent: vec3f, uv: vec2f) -> VertexOutput {
    let worldPosition = model.matrix * localPosition;
    var output: VertexOutput;
    output.position = camera.projection * camera.view * worldPosition;
    output.uv = uv;
    output.fadeDepth = (model.fadeFromZ - worldPosition.z) * model.fadeEnabled;
    output.beamDistance = -1.0;
    if (model.beamHalfLength > 0.0) {
        // Measure from the emitter in metres, even when a cube shortens the beam.
        output.beamDistance = max(0.0, localPosition.x + model.beamHalfLength) * length(model.matrix[0].xyz);
    }
    output.clipDistance = dot(model.clipPlane, localPosition);
    output.worldPosition = worldPosition.xyz;
    output.worldTangent = (model.matrix * vec4f(tangent, 0.0)).xyz;
    output.worldNormal = (model.normalMatrix * vec4f(localNormal, 0.0)).xyz;
    return output;
}

@vertex
fn vertex(input: VertexInput) -> VertexOutput {
    return makeVertexOutput(vec4f(input.position, 1.0), input.normal, input.tangent, input.uv);
}

@vertex
fn vertexSkinned(input: SkinnedVertexInput) -> VertexOutput {
    let skin =
        input.weights.x * jointMatrices[input.joints.x] +
        input.weights.y * jointMatrices[input.joints.y] +
        input.weights.z * jointMatrices[input.joints.z] +
        input.weights.w * jointMatrices[input.joints.w];

    // The cofactor matrix gives the inverse-transpose direction for the skin transform.
    let x = skin[0].xyz;
    let y = skin[1].xyz;
    let z = skin[2].xyz;
    let yz = cross(y, z);
    let skinNormal = mat3x3f(yz, cross(z, x), cross(x, y)) * input.normal;
    let normal = select(skinNormal, -skinNormal, dot(x, yz) < 0.0);
    return makeVertexOutput(skin * vec4f(input.position, 1.0), normal, (skin * vec4f(input.tangent, 0.0)).xyz, input.uv);
}

// Select by surface position so both rooms can be visible through an open door.
fn reflectionRoom(position: vec2f) -> u32 {
    var closest = 0u;
    var best = 1e30;
    for (var i = 0u; i < arrayLength(&roomBounds); i++) {
        let bounds = roomBounds[i];
        let delta = position - clamp(position, bounds.low.xz, bounds.high.xz);
        let distanceSquared = dot(delta, delta);
        if (distanceSquared == 0.0) {
            return i;
        }
        // In connecting corridors use the nearest room.
        if (distanceSquared < best) {
            closest = i;
            best = distanceSquared;
        }
    }
    return closest;
}

// Project the reflected ray onto the room, then look up that hit from the capture center.
fn boxProjectedDirection(position: vec3f, direction: vec3f, room: RoomBounds) -> vec3f {
    let wall = select(room.low, room.high, direction > vec3f(0.0));
    let distances = (wall - position) / max(abs(direction), vec3f(0.000001)) * sign(direction);
    let exit = select(distances, vec3f(1e30), abs(direction) < vec3f(0.000001));
    let t = min(exit.x, min(exit.y, exit.z));
    if (t <= 0.0 || all(room.low == room.high)) {
        return direction;
    }
    let center = (room.low + room.high) * 0.5;
    return position + direction * t - center;
}

struct FragmentOutput {
    @location(0) scene: vec4f,
    @location(1) emission: vec4f,
}

// Only sliding panels need discard. Other pipelines keep early depth testing.
override clipPanel: bool = false;

fn shade(input: VertexOutput) -> FragmentOutput {
    if (clipPanel && input.clipDistance < 0.0) { discard; }
    let geometricNormal = input.worldNormal * inverseSqrt(max(dot(input.worldNormal, input.worldNormal), 0.0001));
    let toCamera = camera.worldPosition.xyz - input.worldPosition;
    let viewDirection = toCamera * inverseSqrt(max(dot(toCamera, toCamera), 0.0001));
    var normal = geometricNormal;
    var uv = input.uv;
    if (textureDimensions(normalTexture).x > 1u) {
        let t = input.worldTangent - normal * dot(input.worldTangent, normal);
        if (dot(t, t) > 0.0001) {
            let tangent = normalize(t);
            let bitangent = cross(normal, tangent);
            let basis = mat3x3f(tangent, bitangent, normal);
            if (effects.parallax != 0u) {
                // One texture repeat per metre. Offset the sample into the recessed
                // edge along the view ray, limiting distortion at grazing angles.
                let eye = transpose(basis) * viewDirection;
                let depth = 1.0 - textureSampleLevel(normalTexture, textureSampler, uv, 0.0).b;
                let offset = eye.xy * (0.009 * depth / max(eye.z, 0.28));
                uv = floor(uv) + clamp(fract(uv) - offset, vec2f(0.0), vec2f(1.0));
            }
            if (effects.normalMapping != 0u) {
                let xy = (textureSampleLevel(normalTexture, textureSampler, uv, 0.0).rg * 255.0 - 128.0) / 127.0;
                let z = sqrt(max(0.0, 1.0 - dot(xy, xy)));
                normal = basis * vec3f(xy, z);
            }
        }
    }
    let texel = textureSampleLevel(baseTexture, textureSampler, uv, 0.0);
    let base = texel * material.baseColorFactor;
    let direction = reflect(-viewDirection, normal);
    var direct = vec3f(0.0);
    for (var i = 0u; i < arrayLength(&lights); i++) {
        let light = lights[i];
        if (light.vectorIntensity.w <= 0.0) {
            continue;
        }
        // Negative inverse range marks a directional light without distance falloff.
        let directional = light.colorInvRangeSquared.w < 0.0;
        let toLight = select(light.vectorIntensity.xyz - input.worldPosition, light.vectorIntensity.xyz, directional);
        let distanceSquared = dot(toLight, toLight);
        let relativeDistanceSquared = distanceSquared * max(light.colorInvRangeSquared.w, 0.0);
        if (relativeDistanceSquared >= 1.0) {
            continue;
        }
        let safeDistanceSquared = max(distanceSquared, 0.0001);
        let lightDirection = toLight * inverseSqrt(safeDistanceSquared);
        let diffuse = dot(normal, lightDirection);
        if (diffuse <= 0.0) {
            continue;
        }
        // Phong highlight peaks when the reflection points toward the camera.
        // Reflect the view once per fragment instead of reflecting every light.
        let specular = pow(max(dot(direction, lightDirection), 0.0), 32.0);
        let rangeFactor = max(1.0 - relativeDistanceSquared * relativeDistanceSquared, 0.0);
        var attenuation = rangeFactor / safeDistanceSquared;
        if (directional) {
            attenuation = 1.0;
            if (effects.shadows != 0u) { attenuation = visibility(input.worldPosition, geometricNormal); }
        }
        let radiance = light.colorInvRangeSquared.rgb * (light.vectorIntensity.w * attenuation);
        direct += radiance * (base.rgb * diffuse + vec3f(0.15 * specular));
    }
    var emission = select(material.emission, material.emission * texel.rgb, material.texturedEmission > 0.0);
    if (effects.laserEffects != 0u && input.beamDistance >= 0.0) {
        let phase = fract(input.beamDistance / 1.8 - camera.seconds * 1.25);
        let pulse = 1.0 - smoothstep(0.0, 0.16, abs(phase - 0.5));
        emission = mix(emission * 0.9, vec3f(6.0, 3.4, 3.0), pulse);
    }
    var color = base.rgb * 0.05 + direct * 0.22 + emission * 1.1;
    if (effects.reflections != 0u && material.environmentStrength > 0.0) {
        let room = reflectionRoom(input.worldPosition.xz);
        let lookup = boxProjectedDirection(input.worldPosition, direction, roomBounds[room]);
        let captured = textureSampleLevel(environmentMap, environmentSampler, lookup, room, 0.0).rgb;
        // Keep the original reflection intensity now that the cube stores linear HDR color.
        let environment = captured / (1.0 + max(captured.r, max(captured.g, captured.b)));
        // Keep rough surfaces subdued even when viewed at a grazing angle.
        let grazing = pow(1.0 - clamp(dot(viewDirection, normal), 0.0, 1.0), 5.0);
        let edgeStrength = min(5.0 * material.environmentStrength, 1.0);
        // The floor tiles and their recessed seams share materials with the walls.
        let isFloor = geometricNormal.y > 0.99 && abs(input.worldPosition.y) < 0.01;
        let reflection = mix(0.6 * material.environmentStrength, edgeStrength, grazing);
        color += environment * reflection * select(1.0, 1.67, isFloor);
    }
    // Leave nearby controls clear and fade distant emissive halos with their surfaces.
    let fog = f32(effects.fog) * 0.42 * smoothstep(4.0, 24.0, length(toCamera));
    let mist = mix(color, vec3f(0.065, 0.105, 0.15), fog);
    let light = 1.0 - smoothstep(0.0, 3.2, input.fadeDepth);
    return FragmentOutput(vec4f(mist * light, base.a), vec4f(emission * (1.0 - fog) * light, 1.0));
}

@fragment
fn fragment(input: VertexOutput) -> FragmentOutput {
    var result = shade(input);
    // The opaque HDR pass has a spare alpha channel. Clip W is linear view depth.
    result.scene.a = 1.0 / input.position.w;
    return result;
}

// Map HDR light to the canvas range here when the composite pass is skipped.
@fragment
fn fragmentDirect(input: VertexOutput) -> @location(0) vec4f {
    let color = shade(input).scene;
    let peak = max(color.r, max(color.g, color.b));
    return vec4f(color.rgb / (1.0 + peak), color.a);
}
