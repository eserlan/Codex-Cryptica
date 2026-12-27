export interface ProposerDraftEntity {
  title: string;
  content: string;
  type: string;
}

export class ProposerDraftStore {
  draftEntity = $state<ProposerDraftEntity | null>(null);

  setDraftEntity(draft: ProposerDraftEntity | null) {
    this.draftEntity = draft;
  }

  promoteToRumor(content: string) {
    this.draftEntity = {
      title: "New Rumor",
      content,
      type: "rumor",
    };
  }

  clearDraftEntity() {
    this.draftEntity = null;
  }
}

export const proposerDraft = new ProposerDraftStore();
