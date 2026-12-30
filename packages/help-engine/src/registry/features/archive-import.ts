import type { FeatureEntry } from "../schema";

export const archiveImport: FeatureEntry = {
  id: "archive-import",
  title: "Import Notes and Files",
  summary:
    "Bring notes or files into your vault from the Import page. The Oracle analyses notes (.txt, .docx, .json). Codex files and CIF world files (.cif.json), including AI-written ones, need no AI key. Existing entries stay as they are unless you choose Update in the review.",
  channel: "production",
  routes: ["/(app)/import"],
  areas: ["import"],
  kinds: "any",
  tabs: [],
  workflows: [
    {
      id: "import-files",
      title: "Import files into this vault",
      steps: [
        "Open the Import page.",
        "Drag files or a folder onto Codex and CIF files, or use Choose Files.",
        "Review what was found, then confirm. Nothing is written before you confirm.",
      ],
      actionIds: ["import.open", "import.open-help"],
    },
    {
      id: "import-ai-world-file",
      title: "Import a world file written by an AI assistant",
      steps: [
        "Copy the prompt from the CIF world file guide at /cif-import and give it to the assistant with your notes.",
        "Save its answer as world.cif.json.",
        "On the Import page, drop it on Codex and CIF files, on its own, or use Choose Files.",
        "Review the entries, links and warnings, then confirm.",
      ],
      actionIds: ["import.open", "import.open-help"],
    },
  ],
  helpIds: ["importing", "thread-weaver-import"],
  related: ["backup-and-restore"],
  actions: [
    {
      id: "import.open",
      action: { type: "navigate", to: "import", label: "Open Import" },
    },
    {
      id: "import.open-help",
      action: {
        type: "openHelp",
        helpId: "importing",
        label: "Read: Importing notes",
      },
    },
  ],
};
