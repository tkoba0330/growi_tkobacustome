import type { Request, Response } from 'express';
import { Router } from 'express';
import { param } from 'express-validator';

import type Crowi from '~/server/crowi';
import { apiV3FormValidator } from '~/server/middlewares/apiv3-form-validator';
import loginRequiredFactory from '~/server/middlewares/login-required';
import loggerFactory from '~/utils/logger';

import { exportPageAsZip } from '../../service/document-export';

const logger = loggerFactory('growi:routes:apiv3:document-export');

const router = Router();

module.exports = (crowi: Crowi): Router => {
  const loginRequiredStrictly = loginRequiredFactory(crowi);

  const validators = {
    exportPage: [
      param('pageId')
        .isMongoId()
        .withMessage('pageId must be a valid MongoDB ObjectId'),
    ],
  };

  router.get(
    '/:pageId',
    loginRequiredStrictly,
    validators.exportPage,
    apiV3FormValidator,
    async (req: Request, res: Response) => {
      const { pageId } = req.params;
      const user = (req as any).user;

      if (user == null) {
        res.status(401).json({ errors: [{ message: 'Login required' }] });
        return;
      }

      try {
        await exportPageAsZip(pageId, user, crowi.fileUploadService, res);
      } catch (err: any) {
        logger.error('Document export failed:', err);
        if (!res.headersSent) {
          res.status(500).json({
            errors: [{ message: err.message ?? 'Document export failed' }],
          });
        }
      }
    },
  );

  return router;
};
