import { Router } from 'express';
import * as DevVideoController from '@/controllers/dev-video.controller';
import { requireLocalUploadAuth, tusProtocol } from '@/middleware/local-video.middleware';

/**
 * Development-only routes behind VIDEO_DRIVER=local: a minimal TUS 1.0.0 server (creation, HEAD, PATCH) and the
 * signed playback page. index.ts mounts this only when the local driver is on and NODE_ENV is not production.
 */
export const devVideoRoutes = Router();

devVideoRoutes.options('/video-tus', tusProtocol, DevVideoController.describeUpload);
devVideoRoutes.post('/video-tus', tusProtocol, requireLocalUploadAuth, DevVideoController.createUpload);
devVideoRoutes.head('/video-tus/:id', tusProtocol, requireLocalUploadAuth, DevVideoController.headUpload);
devVideoRoutes.patch('/video-tus/:id', tusProtocol, requireLocalUploadAuth, DevVideoController.patchUpload);

// The link itself is the credential (signed, per video, expiring), so there is no session check here.
devVideoRoutes.get('/video/embed/:id', DevVideoController.embedPage);
devVideoRoutes.get('/video/file/:id', DevVideoController.videoFile);
