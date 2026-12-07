import crypto from 'node:crypto';

export const buildBackupFilename = (input: {
  dataScope: string;
  format: string;
  now?: Date;
  uuid?: string;
}): string => {
  const timestamp = (input.now ?? new Date()).toISOString().replace(/[-:.]/g, '');
  const identity = input.uuid ?? crypto.randomUUID();
  return `backup_${timestamp}_${identity}_${input.dataScope}.${input.format}`;
};
