import { describe, it, expect, vi, beforeEach } from "vitest";
import { GuestSoundBiteHandler } from "./guest-sound-bite-handler";

describe("GuestSoundBiteHandler", () => {
  let handler: GuestSoundBiteHandler;
  let mockContext: any;
  let mockSoundBiteService: {
    loadFromEntity: ReturnType<typeof vi.fn>;
    pendingAutoPlay: boolean;
  };
  let loadAudioEngine: ReturnType<typeof vi.fn>;
  const conn = { peer: "host", send: vi.fn(), close: vi.fn() } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSoundBiteService = {
      loadFromEntity: vi.fn(),
      pendingAutoPlay: false,
    };
    loadAudioEngine = vi.fn().mockResolvedValue({
      soundBiteService: mockSoundBiteService,
    });
    handler = new GuestSoundBiteHandler(loadAudioEngine as any);

    mockContext = {
      vault: {
        entities: {
          "entity-1": {
            id: "entity-1",
            title: "Bobbie Draper",
            soundBite: {
              transcript: "Hooray!",
              audioFile: "audio/entity-1_soundbite.wav",
            },
          },
          "entity-no-soundbite": {
            id: "entity-no-soundbite",
            title: "No Sound",
          },
        },
      },
      modalUIStore: {
        openSoundBite: vi.fn(),
      },
    };
  });

  it("can handle SOUND_BITE_PLAY type messages", () => {
    expect(handler.canHandle({ type: "SOUND_BITE_PLAY" } as any)).toBe(true);
    expect(handler.canHandle({ type: "ENTITY_UPDATE" } as any)).toBe(false);
  });

  it("lazily initializes audio engine, loads sound bite, sets autoplay, and opens the modal", async () => {
    const msg = {
      type: "SOUND_BITE_PLAY",
      entityId: "entity-1",
    } as any;

    await handler.handle(msg, conn, mockContext);

    expect(loadAudioEngine).toHaveBeenCalledTimes(1);
    expect(mockSoundBiteService.loadFromEntity).toHaveBeenCalledWith(
      mockContext.vault.entities["entity-1"],
    );
    expect(mockSoundBiteService.pendingAutoPlay).toBe(true);
    expect(mockContext.modalUIStore.openSoundBite).toHaveBeenCalledWith(
      "entity-1",
    );
  });

  it("returns early without loading audio engine if entity has no sound bite", async () => {
    const msg = {
      type: "SOUND_BITE_PLAY",
      entityId: "entity-no-soundbite",
    } as any;

    await handler.handle(msg, conn, mockContext);

    expect(loadAudioEngine).not.toHaveBeenCalled();
    expect(mockSoundBiteService.loadFromEntity).not.toHaveBeenCalled();
    expect(mockSoundBiteService.pendingAutoPlay).toBe(false);
    expect(mockContext.modalUIStore.openSoundBite).not.toHaveBeenCalled();
  });

  it("returns early without loading audio engine if entity does not exist", async () => {
    const msg = {
      type: "SOUND_BITE_PLAY",
      entityId: "non-existent-entity",
    } as any;

    await handler.handle(msg, conn, mockContext);

    expect(loadAudioEngine).not.toHaveBeenCalled();
    expect(mockSoundBiteService.loadFromEntity).not.toHaveBeenCalled();
    expect(mockSoundBiteService.pendingAutoPlay).toBe(false);
    expect(mockContext.modalUIStore.openSoundBite).not.toHaveBeenCalled();
  });

  it("propagates loader failure without opening the sound bite modal", async () => {
    loadAudioEngine.mockRejectedValueOnce(new Error("audio load failed"));

    await expect(
      handler.handle(
        { type: "SOUND_BITE_PLAY", entityId: "entity-1" } as any,
        conn,
        mockContext,
      ),
    ).rejects.toThrow("audio load failed");

    expect(mockContext.modalUIStore.openSoundBite).not.toHaveBeenCalled();
  });
});
