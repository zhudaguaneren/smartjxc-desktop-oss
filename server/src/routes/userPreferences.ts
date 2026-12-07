import express, { type NextFunction, type Request, type Response } from 'express';
import { authMiddleware } from '../middleware/auth';
import {
  getUserPreferenceBundle,
  normalizeUserPreferenceInput,
  resetUserPreferenceBundle,
  saveUserPreferenceBundle,
} from '../services/userPreferences';

const router = express.Router();

router.get('/', authMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await getUserPreferenceBundle(req.user!.userId);
    res.json({
      success: true,
      data,
    });
  } catch (error: unknown) {
    next(error);
  }
});

router.put('/', authMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawOverrides = req.body.userOverrides ?? req.body.preferences ?? req.body;
    const userOverrides = normalizeUserPreferenceInput(rawOverrides);
    const data = await saveUserPreferenceBundle(req.user!.userId, userOverrides, req.user!.userId);

    res.json({
      success: true,
      message: '个人显示偏好已保存',
      data,
    });
  } catch (error: unknown) {
    next(error);
  }
});

router.post('/reset', authMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await resetUserPreferenceBundle(req.user!.userId);
    res.json({
      success: true,
      message: '个人显示偏好已重置',
      data,
    });
  } catch (error: unknown) {
    next(error);
  }
});

export default router;
