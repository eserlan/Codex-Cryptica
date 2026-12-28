import { COMMON, DASHES } from "../graph-lab/three-shaders";

/**
 * One piece of a connection: a curve through a bend. Unlike in the lab, every
 * piece has its own width and dashes, since the stylesheet can set them per
 * connection.
 */
export const LINE_VERTEX = /* glsl */ `${COMMON}
in vec3 position;
in vec4 curve;
in vec2 finish;
in vec4 paint;
/** Width, whether the ends are round, dash offset and underlay reach. */
in vec4 stroke;
in vec4 dash;
in vec4 under;
out float across;
out float along;
flat out vec4 lineColour;
flat out vec4 lineStroke;
flat out vec4 lineDash;
flat out vec4 lineUnder;

vec2 towards(vec2 from, vec2 to) {
  vec2 way = to - from;
  return way / max(length(way), 0.001);
}

void main() {
  vec2 a = curve.xy;
  vec2 b = curve.zw;
  vec2 c = finish;
  float t = position.x;
  vec2 at = mix(mix(a, b, t), mix(b, c, t), t);
  vec2 way = towards(mix(a, b, t), mix(b, c, t));
  float reach = under.a > 0.0 ? max(stroke.x * 0.5, stroke.w) : stroke.x * 0.5;
  across = position.y * (reach + 1.0 / zoom);
  along = t * (2.0 * distance(a, c) + distance(a, b) + distance(b, c)) / 3.0;
  lineColour = paint;
  lineStroke = stroke;
  lineDash = dash;
  lineUnder = under;
  gl_Position = toClip(at + vec2(-way.y, way.x) * across);
}
`;

export const LINE_FRAGMENT = /* glsl */ `
precision highp float;
uniform float zoom;
in float across;
in float along;
flat in vec4 lineColour;
flat in vec4 lineStroke;
flat in vec4 lineDash;
flat in vec4 lineUnder;
out vec4 colour;

${DASHES}
void main() {
  float half_ = lineStroke.x * 0.5;
  // A line thinner than a pixel is drawn fainter instead.
  float line = min(cover(abs(across) - half_), lineStroke.x * zoom);
  line *= dashes(along + lineStroke.z, across, lineDash, lineStroke.y * half_);
  float alpha = line * lineColour.a;
  float under = lineUnder.a * cover(abs(across) - lineStroke.w) * (1.0 - alpha);
  colour = vec4(lineColour.rgb * alpha + lineUnder.rgb * under, alpha + under);
}
`;

export const TIP_VERTEX = /* glsl */ `${COMMON}
in vec3 position;
/** Where the tip is, the way it points, and its size. */
in vec4 tip;
in vec4 paint;
flat out vec4 lineColour;

void main() {
  vec2 at = position.xy * tip.w;
  float c = cos(tip.z);
  float s = sin(tip.z);
  lineColour = paint;
  gl_Position = toClip(tip.xy + vec2(at.x * c - at.y * s, at.x * s + at.y * c));
}
`;
