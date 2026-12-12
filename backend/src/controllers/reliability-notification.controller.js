import { reliabilityNotificationService } from "../services/reliability-notification.service.js";

export function createReliabilityNotificationController(
  service = reliabilityNotificationService,
) {
  return {
    async list(req, res) {
      const result = await service.list(req.user._id, req.query);
      return res.json({ message: "Notifications retrieved", ...result });
    },

    async markInAppRead(req, res) {
      const notification = await service.markInAppRead(req.user._id, req.params.id);
      return res.json({ message: "Notification marked as read", notification });
    },

    async markBrowserDelivery(req, res) {
      const notification = await service.markBrowserDelivery(
        req.user._id,
        req.params.id,
        req.body?.delivered,
      );
      return res.json({ message: "Browser notification delivery recorded", notification });
    },
  };
}
