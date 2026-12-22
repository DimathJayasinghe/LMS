import type { RequestHandler } from 'express';
import { AppError } from '@/utils/app-error';
import { isLocalVideoId, isLocalVideoSignatureValid } from '@/utils/local-video-token';

export const TUS_VERSION = '1.0.0';

/** Every TUS answer names the protocol version, and any request that does not speak 1.0.0 gets 412. */
export const tusProtocol: RequestHandler = (req, res, next) => {
  res.setHeader('Tus-Resumable', TUS_VERSION);
  if (req.method === 'OPTIONS' || req.header('Tus-Resumable') === TUS_VERSION) return next();
  res.setHeader('Tus-Version', TUS_VERSION);
  throw new AppError('TUS_VERSION_UNSUPPORTED', 412, `This endpoint speaks TUS ${TUS_VERSION}.`);
};

/**
 * The local twin of Bunny's TUS authorization. tus-js-client repeats the headers the form sets on every request,
 * so each call proves it was authorized for exactly one video: no session cookie, and one video id cannot reach
 * another upload. Put it on the route (not the router) so `req.params.id` is set.
 */
export const requireLocalUploadAuth: RequestHandler = (req, _res, next) => {
  const videoId = req.header('VideoId') ?? '';
  const authorized =
    isLocalVideoId(videoId) &&
    (req.params.id === undefined || req.params.id === videoId) &&
    isLocalVideoSignatureValid('upload', videoId, req.header('AuthorizationExpire') ?? '', req.header('AuthorizationSignature'));
  if (!authorized) throw new AppError('INVALID_UPLOAD_AUTHORIZATION', 401, 'The upload authorization is missing, expired or for another video.');
  next();
};
