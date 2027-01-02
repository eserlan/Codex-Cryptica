import { type BridgeDependencies } from "chat-bridge-engine";
import type { ChatBridgeStoreDependencies } from "./chat-bridge-types";
export function createChatBridgeCommits(
  deps: ChatBridgeStoreDependencies,
  clientName: () => string,
): Pick<
  BridgeDependencies,
  | "commitEntityImage"
  | "createRecord"
  | "commitNote"
  | "commitLabels"
  | "commitAliases"
  | "commitMove"
  | "commitRelationship"
> {
  const whileAllowed = (current: () => boolean) => () =>
    deps.isAllowed() && current();
  // One for each save, as another chat app can connect while it saves.
  const imageWriter = (client = clientName()) =>
    deps.writeEntityImage({
      onAdded: (undo) => {
        deps.notifyEdit(
          `${client} added ${undo.role} image to ${undo.entityTitle}.`,
          {
            label: "Undo",
            run: () => void deps.undoEntityImage(undo),
          },
        );
      },
      onUpdated: (undo) => {
        const verb = undo.replacedBytes ? "replaced" : "updated";
        deps.notifyEdit(
          `${client} ${verb} ${undo.role} image on ${undo.entityTitle}.`,
          {
            label: "Undo",
            run: () => void deps.undoUpdatedImage?.(undo),
          },
        );
      },
      onDetached: (undo) => {
        deps.notifyEdit(
          `${client} removed ${undo.role} image link from ${undo.entityTitle}.`,
          {
            label: "Undo",
            run: () => void deps.undoDetachedImage?.(undo),
          },
        );
      },
    });
  const baseImageWriter = imageWriter();
  const mapImageWriter = (client = clientName()) =>
    deps.writeMapImage?.(({ entityTitle, undo }) =>
      deps.notifyEdit(
        `${client} ${undo ? "replaced the map image" : "added a map"} for ${entityTitle}.`,
        undo
          ? {
              label: "Undo",
              run: () => void deps.undoMapImage?.(undo),
            }
          : undefined,
      ),
    );
  return {
    commitEntityImage: {
      prepareEntity: (entityId, current) =>
        baseImageWriter.prepareEntity(entityId, whileAllowed(current)),
      commitAdd: (snapshot, command, staged, current) =>
        imageWriter().commitAdd(
          snapshot,
          command,
          staged,
          whileAllowed(current),
        ),
      commitUpdate: baseImageWriter.commitUpdate
        ? (snapshot, command, staged, current) =>
            imageWriter().commitUpdate!(
              snapshot,
              command,
              staged,
              whileAllowed(current),
            )
        : undefined,
      commitDetach: baseImageWriter.commitDetach
        ? (snapshot, command, current) =>
            imageWriter().commitDetach!(
              snapshot,
              command,
              whileAllowed(current),
            )
        : undefined,
      commitMapImage: deps.writeMapImage
        ? (edit, current, isExpected) =>
            mapImageWriter()!(edit, whileAllowed(current), isExpected)
        : undefined,
    },
    createRecord: async (cmd, current) => {
      const result = await deps.create(cmd, whileAllowed(current));
      if (result.status === "saved" && current())
        deps.notifyEdit(
          cmd.name === "create_entity"
            ? `${clientName()} created ${cmd.title}.`
            : `${clientName()} added a relationship.`,
        );
      return result;
    },
    commitNote: async (before, edit, current) => {
      const allowed = whileAllowed(current);
      // Another chat app can connect while this saves.
      const client = clientName();
      const result = await deps.write(before, edit, allowed);
      if (result === "saved")
        deps.notifyEdit(`${client} saved changes to ${before.title}.`);
      return result;
    },
    commitLabels: async (before, edit, current) => {
      const allowed = whileAllowed(current);
      const client = clientName();
      const result = await deps.writeLabels(before, edit, allowed);
      if (result.status === "saved")
        deps.notifyEdit(`${client} updated labels on ${before.title}.`);
      return result;
    },
    commitAliases: async (before, edit, current) => {
      const allowed = whileAllowed(current);
      const client = clientName();
      const result = await deps.writeAliases(before, edit, allowed);
      if (result.status === "saved")
        deps.notifyEdit(`${client} updated aliases on ${before.title}.`);
      return result;
    },
    commitRelationship: async (command, current) => {
      const client = clientName();
      const result = await deps.writeRelationship(
        command,
        whileAllowed(current),
      );
      if (result.status === "saved")
        deps.notifyEdit(
          command.name === "delete_relationship"
            ? `${client} removed a relationship.`
            : `${client} changed a relationship.`,
        );
      return result;
    },
    commitMove: async (before, edit, current) => {
      const allowed = whileAllowed(current);
      const client = clientName();
      const result = await deps.writeMove(before, edit, allowed);
      if (
        result.status === "saved" &&
        result.oldParentId !== result.newParentId
      ) {
        deps.notifyEdit(`${client} moved ${before.title}.`);
      }
      return result;
    },
  };
}
