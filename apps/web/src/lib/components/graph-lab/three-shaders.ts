import { SIDE } from "./art-texture";
import { SHIELD } from "./look";

const vec2 = (x: number, y: number) => `vec2(${x.toFixed(4)}, ${y.toFixed(4)})`;
const corners = Array.from({ length: SHIELD.length / 2 }, (_, i) =>
  vec2(SHIELD[i * 2], SHIELD[i * 2 + 1]),
);

/** The theme's node shape: a circle, or a shield inside a box from -1 to 1. */
const SHAPE = /* glsl */ `
uniform bool shield;
const int CORNERS = ${corners.length};
const vec2 corner[CORNERS] = vec2[CORNERS](${corners.join(", ")});
`;

// All shaders look positions up by node index in one texture, so moving the
// graph costs a single upload however many edges there are.
const COMMON = /* glsl */ `
precision highp float;
precision highp int;
uniform highp sampler2D positions;
uniform vec2 centre;
uniform vec2 viewport;
uniform float zoom;

vec2 place(uint node) {
  return texelFetch(positions, ivec2(int(node & 255u), int(node >> 8u)), 0).xy;
}

vec4 toClip(vec2 world) {
  vec2 pixels = (world - centre) * zoom;
  return vec4(pixels.x * 2.0 / viewport.x, -pixels.y * 2.0 / viewport.y, 0.0, 1.0);
}
`;

export const NODE_VERTEX = /* glsl */ `${COMMON}
in vec3 position;
in uint node;
in vec4 fill;
in vec4 border;
in vec4 glow;
/** Radius, border width, how far the glow reaches, and opacity. */
in vec4 measures;
/** Border style, whether the glow is square, and the picture's layer. */
in vec3 kinds;
out vec2 at;
flat out vec4 fillColour;
flat out vec4 borderColour;
flat out vec4 glowColour;
flat out vec4 sizes;
flat out vec3 kind;

void main() {
  float reach = max(measures.y * 0.5, glow.a > 0.0 ? measures.z : 0.0);
  // One extra pixel to soften the outline.
  at = position.xy * (measures.x + reach + 1.0 / zoom);
  fillColour = fill;
  borderColour = border;
  glowColour = glow;
  sizes = measures;
  kind = kinds;
  gl_Position = toClip(place(node) + at);
}
`;

export const NODE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2DArray;
${SHAPE}
const float ART_SIDE = ${SIDE.toFixed(1)};
uniform sampler2DArray art;
uniform float zoom;
uniform bool textured;
/** Layers below this hold the theme's texture, not a picture. */
uniform float ownArt;
in vec2 at;
flat in vec4 fillColour;
flat in vec4 borderColour;
flat in vec4 glowColour;
flat in vec4 sizes;
flat in vec3 kind;
out vec4 colour;

/** Distance outside the node's outline, and the way along that outline. */
vec2 outline(vec2 p, float radius) {
  if (!shield) return vec2(length(p) - radius, (atan(p.y, p.x) + 3.14159265) * radius);
  float nearest = 1e12;
  float along = 0.0;
  float walked = 0.0;
  bool inside = true;
  for (int i = 0; i < CORNERS; i++) {
    vec2 a = corner[i] * radius;
    vec2 side = corner[(i + 1) % CORNERS] * radius - a;
    vec2 to = p - a;
    float t = clamp(dot(to, side) / dot(side, side), 0.0, 1.0);
    vec2 away = to - side * t;
    float distance = dot(away, away);
    if (distance < nearest) {
      nearest = distance;
      along = walked + t * length(side);
    }
    if (side.x * to.y - side.y * to.x < 0.0) inside = false;
    walked += length(side);
  }
  return vec2(sqrt(nearest) * (inside ? -1.0 : 1.0), along);
}

/** How much of this pixel lies within a distance of zero. */
float cover(float distance) {
  return clamp(0.5 - distance * zoom, 0.0, 1.0);
}

/** Lays one premultiplied colour over another. */
vec4 over(vec4 top, vec4 under) {
  return top + under * (1.0 - top.a);
}

vec4 paint(vec4 from, float amount) {
  float alpha = from.a * amount;
  return vec4(from.rgb * alpha, alpha);
}

void main() {
  float radius = sizes.x;
  float borderWidth = sizes.y;
  float style = kind.x;
  vec2 edge = outline(at, radius);

  float glowSize = radius + sizes.z;
  float rounding = min(glowSize * 0.5, 8.0);
  vec2 square = abs(at) - glowSize + rounding;
  float glowEdge = kind.y > 0.5
    ? length(max(square, 0.0)) + min(max(square.x, square.y), 0.0) - rounding
    : length(at) - glowSize;

  float inside = cover(edge.x);
  colour = paint(fillColour, inside);
  if (kind.z >= ownArt || (textured && kind.z >= 0.0)) {
    // Inside a branch, the right size of picture has to be named.
    float level = log2(ART_SIDE / (2.0 * radius * zoom));
    vec3 spot = vec3(at / radius * 0.5 + 0.5, kind.z);
    colour = over(textureLod(art, spot, level) * inside, colour);
  }

  float line = cover(abs(edge.x) - borderWidth * 0.5);
  if (style == 1.0) {
    float walked = mod(edge.y, 6.0);
    line *= cover(abs(walked - 2.0) - 2.0);
  } else if (style == 2.0) {
    // Too fine to tell apart when small, so it blends into an even tone.
    float spot = cover(abs(mod(edge.y, 2.0) - 1.0) - 0.5);
    line *= mix(0.5, spot, clamp(zoom - 0.5, 0.0, 1.0));
  }
  colour = over(paint(borderColour, line), colour);
  // The middle of a double border is cut out, down to the glow.
  if (style == 3.0) colour *= 1.0 - cover(abs(edge.x) - borderWidth / 6.0);
  // As in Cytoscape, the glow does not fade with the node.
  colour = over(colour * sizes.w, paint(glowColour, cover(glowEdge)));
}
`;

const EDGE_COMMON = /* glsl */ `${COMMON}
in vec3 position;
/** Start and bending point of a connection, and then its end. */
in vec4 curve;
in vec2 finish;
in vec4 paint;

vec2 towards(vec2 from, vec2 to) {
  vec2 way = to - from;
  return way / max(length(way), 0.001);
}
`;

export const EDGE_VERTEX = /* glsl */ `${EDGE_COMMON}
uniform float width;
uniform float arrowGap;
uniform float halo;
uniform bool simple;
out float across;
out float along;
flat out vec4 lineColour;

void main() {
  vec2 a = curve.xy;
  vec2 b = curve.zw;
  vec2 c = finish;
  if (simple) b = (a + c) * 0.5;
  // The line stops a little short of its arrow.
  else c += towards(c, b) * min(arrowGap, distance(c, b));
  float t = position.x;
  vec2 at = mix(mix(a, b, t), mix(b, c, t), t);
  vec2 way = towards(mix(a, b, t), mix(b, c, t));
  across = position.y * (width * 0.5 + (halo > 0.0 ? 2.0 : 0.0) + 1.0 / zoom);
  along = t * (2.0 * distance(a, c) + distance(a, b) + distance(b, c)) / 3.0;
  lineColour = paint;
  gl_Position = toClip(at + vec2(-way.y, way.x) * across);
}
`;

export const EDGE_FRAGMENT = /* glsl */ `
precision highp float;
uniform float zoom;
uniform float width;
uniform float halo;
uniform vec3 background;
/** Two lengths of line and gap, or all zero for a solid line. */
uniform vec4 dash;
uniform float dashOffset;
uniform bool roundDash;
in float across;
in float along;
flat in vec4 lineColour;
out vec4 colour;

float cover(float distance) {
  return clamp(0.5 - distance * zoom, 0.0, 1.0);
}

void main() {
  float half_ = width * 0.5;
  // A line thinner than a pixel is drawn fainter instead.
  float line = min(cover(abs(across) - half_), width * zoom);
  float total = dash.x + dash.y + dash.z + dash.w;
  if (total > 0.0) {
    float cap = roundDash ? half_ : 0.0;
    float at = mod(along + dashOffset + cap, total) - cap;
    float second = dash.x + dash.y;
    float gap = min(
      max(-cap - at, at - dash.x - cap),
      max(second - cap - at, at - second - dash.z - cap)
    );
    float share = min(1.0, (dash.x + dash.z + 4.0 * cap) / total);
    // Dashes smaller than a pixel blend into an even tone.
    line *= mix(share, cover(gap), clamp(total * zoom / 2.0 - 0.5, 0.0, 1.0));
  }
  float alpha = line * lineColour.a;
  float under = halo * min(cover(abs(across) - half_ - 2.0), 1.0) * (1.0 - alpha);
  colour = vec4(lineColour.rgb * alpha + background * under, alpha + under);
}
`;

export const ARROW_VERTEX = /* glsl */ `${EDGE_COMMON}
uniform float arrowSize;
flat out vec4 lineColour;

void main() {
  vec2 back = towards(finish, curve.zw);
  vec2 at = finish + (back * position.x + vec2(-back.y, back.x) * position.y) * arrowSize;
  lineColour = paint;
  gl_Position = toClip(at);
}
`;

export const ARROW_FRAGMENT = /* glsl */ `
precision highp float;
flat in vec4 lineColour;
out vec4 colour;

void main() {
  colour = vec4(lineColour.rgb * lineColour.a, lineColour.a);
}
`;
