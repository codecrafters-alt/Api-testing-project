import { monitorService } from "../services/monitor.service.js";

export function createMonitorController({
  service = monitorService,
  scheduler,
  alertLifecycle,
} = {}) {
  return {
    async create(req, res) {
      const monitor = await service.create(req.user._id, req.body);
      if (monitor.active) scheduler?.scheduleMonitor(monitor);
      return res.status(201).json({
        message: "Monitor created",
        monitor: service.toSafeMonitor(monitor),
      });
    },

    async list(req, res) {
      const monitors = await service.list(req.user._id);
      return res.json({
        message: "Monitors retrieved",
        monitors: monitors.map(service.toSafeMonitor),
      });
    },

    async get(req, res) {
      const monitor = await service.get(req.user._id, req.params.id);
      return res.json({
        message: "Monitor retrieved",
        monitor: service.toSafeMonitor(monitor),
      });
    },

    async update(req, res) {
      const current = await service.get(req.user._id, req.params.id);
      const disabling = current.active && req.body?.active === false;
      if (disabling) scheduler?.unscheduleMonitor(current._id);
      let monitor;
      try {
        monitor = await service.update(req.user._id, req.params.id, req.body);
      } catch (error) {
        if (disabling) scheduler?.scheduleMonitor(current);
        throw error;
      }
      if (monitor.active) scheduler?.scheduleMonitor(monitor);
      else scheduler?.unscheduleMonitor(monitor._id);
      if (disabling) {
        await alertLifecycle?.pauseMonitor(req.user._id, req.params.id);
      }
      return res.json({
        message: "Monitor updated",
        monitor: service.toSafeMonitor(monitor),
      });
    },

    async setActive(req, res) {
      const current = await service.get(req.user._id, req.params.id);
      const disabling = current.active && req.body?.active === false;
      if (disabling) scheduler?.unscheduleMonitor(current._id);
      let monitor;
      try {
        monitor = await service.setActive(
          req.user._id,
          req.params.id,
          req.body?.active,
        );
      } catch (error) {
        if (disabling) scheduler?.scheduleMonitor(current);
        throw error;
      }
      if (monitor.active) scheduler?.scheduleMonitor(monitor);
      else scheduler?.unscheduleMonitor(monitor._id);
      if (disabling) {
        await alertLifecycle?.pauseMonitor(req.user._id, req.params.id);
      }
      return res.json({
        message: "Monitor status updated",
        monitor: service.toSafeMonitor(monitor),
      });
    },

    async remove(req, res) {
      const current = await service.get(req.user._id, req.params.id);
      scheduler?.unscheduleMonitor(current._id);
      let result;
      try {
        result = await service.remove(req.user._id, req.params.id);
      } catch (error) {
        if (current.active) scheduler?.scheduleMonitor(current);
        throw error;
      }
      await alertLifecycle?.pauseMonitor(req.user._id, req.params.id, true);
      return res.json({ message: "Monitor deleted", id: result.id });
    },

    async results(req, res) {
      const result = await service.getResults(
        req.user._id,
        req.params.id,
        req.query,
      );
      return res.json({ message: "Monitoring results retrieved", ...result });
    },
  };
}
