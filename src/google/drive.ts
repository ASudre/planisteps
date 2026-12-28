import type { Attachment } from '../steps';
import { requester } from './request';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export function driveClient(token: string) {
  const request = requester(token);
  return {
    async createFolder(name: string): Promise<string> {
      const body = JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' });
      return (await request(`${API}/files`, { method: 'POST', body })).id;
    },

    /** Who else can open the files folder. */
    async listShares(folderId: string): Promise<{ id: string; email: string; role: string }[]> {
      const fields = 'permissions(id,emailAddress,role)';
      const res = await request(`${API}/files/${folderId}/permissions?pageSize=100&fields=${fields}`);
      return res.permissions
        .filter((p: any) => p.role !== 'owner')
        .map((p: any) => ({ id: p.id, role: p.role, email: p.emailAddress ?? 'Anyone with the link' }));
    },

    async share(folderId: string, email: string, role: 'writer' | 'reader'): Promise<void> {
      const body = JSON.stringify({ type: 'user', role, emailAddress: email });
      await request(`${API}/files/${folderId}/permissions`, { method: 'POST', body });
    },

    async unshare(folderId: string, permissionId: string): Promise<void> {
      await request(`${API}/files/${folderId}/permissions/${permissionId}`, { method: 'DELETE' });
    },

    async upload(folderId: string, file: File): Promise<Attachment> {
      const mimeType = file.type || 'application/octet-stream';
      const boundary = `planisteps-${crypto.randomUUID()}`;
      const metadata = JSON.stringify({ name: file.name, parents: [folderId] });
      const body = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
        `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
        file,
        `\r\n--${boundary}--`,
      ]);
      const created = await request(`${UPLOAD}/files?uploadType=multipart&fields=webViewLink,name,mimeType`, {
        method: 'POST',
        body,
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      });
      return { fileUrl: created.webViewLink, title: created.name, mimeType: created.mimeType };
    },
  };
}
