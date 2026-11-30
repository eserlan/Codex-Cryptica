// Compatibility facade for the published snapshot API.
export { getCorsHeaders, getWriteToken } from "./publish-http";
export { handlePublishVault } from "./publish-bundle";
export {
  handleGetBundle,
  handleGetManifest,
  handleGetAsset,
} from "./publish-read";
export { handleUploadAsset, handleDeleteAsset } from "./publish-assets";
export { handleDeleteVault } from "./publish-delete";
