import { imageFocusBackgroundPosition, type StylingTemplate } from "schema";

const RESOLVED_IMAGE_NODE_SELECTOR =
  "node[resolvedImage][resolvedImage != 'none'], node[image][resolvedImage][resolvedImage != 'none'], node[thumbnail][resolvedImage][resolvedImage != 'none']";

export const getPortraitStyle = () => ({
  "background-image": "data(resolvedImage)",
  "background-clip": "node",
  "background-fit": "cover",
  "background-position-x": (ele: any) =>
    imageFocusBackgroundPosition(ele.data("imageFocus")).x,
  "background-position-y": (ele: any) =>
    imageFocusBackgroundPosition(ele.data("imageFocus")).y,
});

export const getImageStyles = (template: StylingTemplate): any[] => {
  const { tokens } = template;
  const isFantasy = template.id === "fantasy";
  return [
    {
      selector: RESOLVED_IMAGE_NODE_SELECTOR,
      style: {
        ...getPortraitStyle(),
        "background-image-crossorigin": "null",
        "background-opacity": 1,
        "border-color": tokens.primary,
      },
    },

    {
      selector:
        "node[isSilhouette][resolvedImage][resolvedImage != 'none'][resolvedImage !^= 'https://assets.codexcryptica.com/adventure-artwork/']",
      style: {
        // `none`, not `contain`: cytoscape applies background-width/height
        // first and then, for `contain`, rescales the image to fill the node
        // box — which cancelled the 72% and let the glyph spill outside
        // non-rectangular nodes (the fantasy shield especially), since
        // background-clip is none. With `none` the 72% stands and
        // background-position 50% centres what is left.
        "background-fit": "none",
        // The fantasy shield is the one non-rectangular node shape: it tapers
        // to a point, so a glyph sized and centred for the bounding box hangs
        // over the sides. A smaller box, sat slightly high, lands in the part
        // of the shield that is actually wide.
        "background-width": isFantasy ? "64%" : "72%",
        "background-height": isFantasy ? "64%" : "72%",
        "background-clip": "none",
        "background-image": "data(resolvedImage)",
        "background-image-crossorigin": "null",
        "background-position-x": "50%",
        "background-position-y": isFantasy ? "44%" : "50%",
        // Opaque, not 0.95: the silhouette's fill colour is contrast-checked
        // against the node tone itself (issue #2680), so the tone has to be
        // what is actually painted rather than a near-miss blend with the
        // canvas behind it.
        "background-opacity": 1,
        "border-color": tokens.primary,
      },
    },
  ];
};
