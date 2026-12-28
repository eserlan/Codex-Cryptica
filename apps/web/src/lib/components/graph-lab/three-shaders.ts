// Both shaders look positions up by node index in one texture, so moving the
// graph costs a single upload however many edges there are.
const COMMON = /* glsl */ `
precision highp float;
precision highp int;
uniform highp sampler2D positions;
uniform vec2 centre;
uniform vec2 viewport;
uniform float zoom;

vec2 toPixels(uint node) {
  ivec2 at = ivec2(int(node & 255u), int(node >> 8u));
  return (texelFetch(positions, at, 0).xy - centre) * zoom;
}

vec4 toClip(vec2 pixels) {
  return vec4(pixels.x * 2.0 / viewport.x, -pixels.y * 2.0 / viewport.y, 0.0, 1.0);
}
`;

export const NODE_VERTEX = /* glsl */ `${COMMON}
in vec3 position;
in float radius;
in vec3 fill;
in vec3 border;
in float layer;
in float emphasis;
out vec2 at;
out vec3 fillColour;
out vec3 borderColour;
flat out float artLayer;
flat out float strength;
flat out float ring;

void main() {
  float pixels = radius * zoom;
  at = position.xy * 1.15;
  fillColour = fill;
  borderColour = border;
  artLayer = layer;
  strength = emphasis;
  ring = max(emphasis == 1.0 ? 6.0 / radius : 4.0 / radius, 1.2 / pixels);
  gl_Position = toClip(toPixels(uint(gl_InstanceID)) + at * pixels);
}
`;

export const NODE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray art;
uniform vec3 highlight;
in vec2 at;
in vec3 fillColour;
in vec3 borderColour;
flat in float artLayer;
flat in float strength;
flat in float ring;
out vec4 colour;

void main() {
  float distance = length(at);
  float soft = fwidth(distance);
  vec3 body = fillColour;
  // Sampled outside any branch: mipmapping needs neighbouring pixels.
  vec4 picture = texture(art, vec3(at * 0.5 + 0.5, max(artLayer, 0.0)));
  if (artLayer >= 0.0) body = body * (1.0 - picture.a) + picture.rgb;
  vec3 edge = strength == 1.0 ? highlight : borderColour;
  float inRing = smoothstep(1.0 - ring - soft, 1.0 - ring, distance);
  float alpha = 1.0 - smoothstep(1.0 - soft, 1.0, distance);
  colour = vec4(mix(body, edge, inRing), alpha * (strength == 2.0 ? 0.18 : 1.0));
}
`;

export const EDGE_VERTEX = /* glsl */ `${COMMON}
in vec3 position;
in uvec2 ends;
in float emphasis;
out float across;
flat out float strength;
flat out float halfWidth;

void main() {
  vec2 a = toPixels(ends.x);
  vec2 b = toPixels(ends.y);
  vec2 along = b - a;
  vec2 side = vec2(-along.y, along.x) / max(length(along), 0.001);
  halfWidth = clamp(zoom, 0.5, 1.5) * (emphasis == 1.0 ? 1.2 : 0.7);
  // One extra pixel on each side to soften the outline.
  across = position.y * (halfWidth + 1.0);
  strength = emphasis;
  gl_Position = toClip(mix(a, b, position.x) + side * across);
}
`;

export const EDGE_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 edge;
uniform vec3 highlight;
in float across;
flat in float strength;
flat in float halfWidth;
out vec4 colour;

void main() {
  float cover = clamp(halfWidth + 0.5 - abs(across), 0.0, 1.0);
  float opacity = strength == 1.0 ? 0.95 : strength == 2.0 ? 0.06 : 0.45;
  colour = vec4(strength == 1.0 ? highlight : edge, cover * opacity);
}
`;
