import { Readable } from 'node:stream';
import {
  CAMERA_PHOTO_EXPORT_HEADER,
  type CameraActiveMatch,
  type CameraPhotoExport,
  type CameraPhotoExportDeletion,
  type CameraPhotoSummary,
} from '@autoscore/schema';
import type { FastifyInstance } from 'fastify';
import type { CameraPhotoService } from '../camera-photo-service.js';
import { ownCameraMatchCheck, type MatchRouteOptions } from './matches.js';

// Zdjęcie ma najwyżej 2 MiB, czyli około 2,7 MiB w base64, plus pola JSON.
export const CAMERA_PHOTO_BODY_LIMIT = 3 * 1024 * 1024;

interface CameraIdParams {
  Params: { cameraId: string };
}

interface ExportParams {
  Params: { cameraId: string; exportId: string };
}

interface ThrowParams {
  Params: { id: string; throwId: string };
}

export function cameraPhotoRoutes(app: FastifyInstance, service: CameraPhotoService, options: MatchRouteOptions): void {
  app.get<CameraIdParams>('/cameras/:cameraId/active-match', (request): Promise<CameraActiveMatch> =>
    service.activeMatch(request.params.cameraId),
  );

  app.post<CameraIdParams>('/cameras/:cameraId/photos', { bodyLimit: CAMERA_PHOTO_BODY_LIMIT }, async (request, reply) => {
    const { statusCode, photo } = await service.upload(request.params.cameraId, request.body);
    return reply.code(statusCode).send(photo);
  });

  app.get<CameraIdParams>('/cameras/:cameraId/photos', (request): Promise<CameraPhotoSummary> => service.summary(request.params.cameraId));

  app.get<CameraIdParams>('/cameras/:cameraId/photos/export', async (request, reply) => {
    const { cameraId } = request.params;
    const { exportId, zip } = await service.export(cameraId);
    return reply
      .header('content-type', 'application/zip')
      .header('content-disposition', `attachment; filename="autoscore-photos-${cameraId}.zip"`)
      .header(CAMERA_PHOTO_EXPORT_HEADER, exportId)
      .send(Readable.from(zip, { objectMode: false }));
  });

  app.get<ExportParams>('/cameras/:cameraId/photos/exports/:exportId', (request): Promise<CameraPhotoExport> =>
    service.findExport(request.params.cameraId, request.params.exportId),
  );

  app.delete<ExportParams>('/cameras/:cameraId/photos/exports/:exportId', (request): Promise<CameraPhotoExportDeletion> =>
    service.deleteExport(request.params.cameraId, request.params.exportId),
  );

  app.get<ThrowParams>('/matches/:id/throws/:throwId/photo', { preHandler: ownCameraMatchCheck(options) }, async (request, reply) => {
    const jpeg = await service.throwPhoto(request.params.id, request.params.throwId);
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, max-age=3600').send(jpeg);
  });
}
