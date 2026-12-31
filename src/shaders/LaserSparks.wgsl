struct Contact {
    point: vec3f,
    seconds: f32,
    outward: vec3f,
    padding: f32,
}

@group(0) @binding(0) var<storage, read> contacts: array<Contact>;
@group(0) @binding(1) var<storage, read_write> particles: array<vec4f>;

// One group per blocked beam. Solve short ballistic paths directly from contact time.
@compute @workgroup_size(8)
fn sparks(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
    let hit = contacts[group.x];
    let index = group.x * 8u + lane;
    let origin = hit.point + 0.024 * hit.outward;
    if (lane == 0u) {
        particles[index] = vec4f(origin, -2.0);
        return;
    }
    // A small burst on impact, then stagger the sparks while the beam remains blocked.
    let id = f32(lane);
    let period = 0.41 + 0.035 * id;
    let cycle = floor(hit.seconds / period);
    let t = hit.seconds - cycle * period;
    let angle = id * 2.4 + cycle * 4.1;
    let side = cross(hit.outward, vec3f(0, 1, 0));
    let velocity = hit.outward * (0.32 + 0.26 * fract(id * 0.62))
        + side * cos(angle) * 0.95 + vec3f(0, 0.5 + sin(angle) * 1.15, 0);
    let position = origin + velocity * t - vec3f(0, 4.905 * t * t, 0);
    let fade = 1.0 - smoothstep(0.06, 0.29, t);
    // Negative w selects the small spark billboard instead of the spike impact burst.
    particles[index] = vec4f(position, -max(0.001, fade));
}
