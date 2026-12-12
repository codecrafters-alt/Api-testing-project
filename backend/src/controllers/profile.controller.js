import { profileService } from "../services/profile.service.js";

export function createProfileController(service = profileService) {
  return {
    getProfile(req, res) {
      return res.json({
        message: "Profile retrieved",
        profile: service.getProfile(req.user),
      });
    },

    async updateProfile(req, res) {
      const profile = await service.updateProfile(req.user, req.body);
      return res.json({
        message: "Profile updated",
        profile,
      });
    },
  };
}
