import { leanModelToJson } from "trabecula/utils/server/mongo";
import * as models from "medior/_generated/server/models";
import { dayjs } from "medior/utils/common";
import { socket } from "medior/utils/server/rpc";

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

export const notifyOperationError = ({
  error,
  label,
}: Pick<models.BackgroundOperationSchema, "error" | "label">) =>
  notifyOperation(error ? `${label} failed: ${error}` : `${label} failed.`, "error");

export const notifyOperationWaiting = (message: string) =>
  notifyOperation(message, "warning", true);
