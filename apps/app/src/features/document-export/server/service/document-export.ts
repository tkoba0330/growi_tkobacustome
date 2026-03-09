import path from 'node:path';
import { Readable } from 'node:stream';
import type { IPage, IUser } from '@growi/core';
import archiver from 'archiver';
import type { Response } from 'express';
import mongoose from 'mongoose';

import type { PageModel } from '~/server/models/page';
import type { FileUploader } from '~/server/service/file-uploader';
import loggerFactory from '~/utils/logger';

import type { AttachmentMapping } from '../../interfaces/document-export';

const logger = loggerFactory('growi:services:DocumentExportService');

// Match attachment links in markdown: [text](/attachment/{24-char-hex-id}) or ![text](/attachment/{24-char-hex-id})
const ATTACHMENT_LINK_REGEX = /(!?\[.*?\])\(\/attachment\/([0-9a-f]{24})\)/g;

function buildUniqueFileName(
  originalName: string,
  usedNames: Set<string>,
): string {
  if (!usedNames.has(originalName)) {
    usedNames.add(originalName);
    return originalName;
  }

  const ext = path.extname(originalName);
  const base = path.basename(originalName, ext);
  let counter = 1;
  let candidate = `${base}_${counter}${ext}`;
  while (usedNames.has(candidate)) {
    counter += 1;
    candidate = `${base}_${counter}${ext}`;
  }
  usedNames.add(candidate);
  return candidate;
}

function extractAttachmentIds(markdownBody: string): string[] {
  const ids: string[] = [];
  let match: RegExpExecArray | null;
  const regex = new RegExp(ATTACHMENT_LINK_REGEX.source, 'g');
  match = regex.exec(markdownBody);
  while (match != null) {
    ids.push(match[2]);
    match = regex.exec(markdownBody);
  }
  return [...new Set(ids)];
}

function replaceAttachmentLinks(
  markdownBody: string,
  mappings: Map<string, string>,
): string {
  return markdownBody.replace(
    ATTACHMENT_LINK_REGEX,
    (fullMatch, prefix, attachmentId) => {
      const exportFileName = mappings.get(attachmentId);
      if (exportFileName == null) {
        return fullMatch;
      }
      return `${prefix}(attachments/${exportFileName})`;
    },
  );
}

export async function exportPageAsZip(
  pageId: string,
  user: IUser,
  fileUploadService: FileUploader,
  res: Response,
): Promise<void> {
  const Page = mongoose.model<IPage, PageModel>('Page');

  const isAccessible = await Page.isAccessiblePageByViewer(pageId, user);
  if (!isAccessible) {
    throw new Error('Page not found or not accessible');
  }

  const page = await Page.findById(pageId).populate('revision');
  if (page == null) {
    throw new Error('Page not found');
  }

  const revision = page.revision as any;
  if (revision == null || revision.body == null) {
    throw new Error('Page has no content');
  }

  const markdownBody: string = revision.body;
  const pagePath = page.path ?? '/Untitled';
  const pageTitle = path.basename(pagePath) || 'index';

  // Find attachments linked in the markdown
  const attachmentIds = extractAttachmentIds(markdownBody);

  const Attachment = mongoose.model('Attachment');
  const attachments = await Attachment.find({
    _id: { $in: attachmentIds },
  }).exec();

  // Build mappings with unique file names
  const usedNames = new Set<string>();
  const mappings = new Map<string, string>();
  const attachmentMappingList: AttachmentMapping[] = [];

  for (const attachment of attachments) {
    const doc = attachment as any;
    const originalName: string = doc.originalName ?? `${doc._id}`;
    const exportFileName = buildUniqueFileName(originalName, usedNames);
    const idStr = String(doc._id);
    mappings.set(idStr, exportFileName);
    attachmentMappingList.push({
      attachmentId: idStr,
      originalName,
      exportFileName,
    });
  }

  // Replace links in markdown
  const processedMarkdown = replaceAttachmentLinks(markdownBody, mappings);

  // Create ZIP archive
  const archive = archiver('zip', { zlib: { level: 6 } });
  const zipFileName = `${pageTitle}.zip`;

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${encodeURIComponent(zipFileName)}"`,
  );

  archive.pipe(res);

  // Add markdown file
  archive.append(processedMarkdown, { name: `${pageTitle}.md` });

  // Add attachment files
  for (const mapping of attachmentMappingList) {
    try {
      const attachmentDoc = attachments.find(
        (a) => String(a._id) === mapping.attachmentId,
      );
      if (attachmentDoc == null) continue;

      const readable = await fileUploadService.findDeliveryFile(
        attachmentDoc as any,
      );
      archive.append(Readable.from(readable), {
        name: `attachments/${mapping.exportFileName}`,
      });
    } catch (err) {
      logger.warn('Failed to read attachment file, skipping:', {
        attachmentId: mapping.attachmentId,
        error: err,
      });
    }
  }

  await archive.finalize();
}
