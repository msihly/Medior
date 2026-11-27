import * as models from "medior/_generated/server/models";
import { leanModelToJson } from "trabecula/utils/server/mongo";
import { dayjs } from "medior/utils/common";
import { socket } from "medior/utils/server/rpc";

/** Saves a notification and sends it to the app. */
export const createNotification = async ({
  isWaiting = false,
  message,
  type,
}: Pick<models.NotificationSchema, "message" | "type"> &
  Partial<Pick<models.NotificationSchema, "isWaiting">>) => {
  const notification = leanModelToJson<models.NotificationSchema>(
    (
      await models.NotificationModel.create({
        dateCreated: dayjs().toISOString(),
        isRead: false,
        isWaiting,
        message,
        type,
      })
    ).toObject(),
  );

  socket.emitVolatile("onNotificationCreated", notification);

  return notification;
};

/** Saves a notification about an operation, logging a failed save instead of throwing, so the operation ends the same either way. */
const notifyOperation = async (
  message: string,
  type: models.NotificationSchema["type"],
  isWaiting = false,
) => {
  try {
    await createNotification({ isWaiting, message, type });
  } catch (error) {
    console.error("Failed to report a background operation:", error);
  }
};

/** Notifies that an operation ended in an error, naming it and its error. */
export const notifyOperationError = ({
  error,
  label,
}: Pick<models.BackgroundOperationSchema, "error" | "label">) =>
  notifyOperation(error ? `${label} failed: ${error}` : `${label} failed.`, "error");

/** Notifies that an operation stopped to wait on the user, with what continues it, marked as waiting so it flashes the taskbar. */
export const notifyOperationWaiting = (message: string) =>
  notifyOperation(message, "warning", true);
