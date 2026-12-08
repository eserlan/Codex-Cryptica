import type { Category, StylingTemplate } from "schema";
import { getBaseNodeStyles, getCategoryStyles } from "./graph-node-styles";
import { getEdgeStyles } from "./graph-edge-styles";
import { getImageStyles } from "./graph-image-styles";
import {
  getFocusStyles,
  getImportantStyles,
  getRevealedStyles,
  getSelectionStyles,
  getSourceSelectionStyle,
} from "./graph-state-styles";

export const getGraphStyle = (
  template: StylingTemplate,
  categories: Category[],
  showImages: boolean,
): any[] => [
  ...getBaseNodeStyles(template),
  ...(showImages ? getImageStyles(template) : []),
  getSourceSelectionStyle(template),
  ...getEdgeStyles(template),
  ...getFocusStyles(),
  ...getCategoryStyles(template, categories),
  ...getImportantStyles(template),
  ...getRevealedStyles(template, showImages),
  ...getSelectionStyles(template),
];
