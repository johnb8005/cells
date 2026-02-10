export interface CloudFile {
  id: string;
  name: string;
  updatedAt: string;
  isPublic: boolean;
  shareToken: string | null;
  provider: CloudProvider;
}

export type CloudProvider = 'infomaniak' | 'aws_s3' | 'custom_s3';

export interface CloudProviderConfig {
  id: CloudProvider;
  name: string;
  description: string;
  available: boolean;
}

export const CLOUD_PROVIDERS: CloudProviderConfig[] = [
  {
    id: 'infomaniak',
    name: 'Infomaniak',
    description: 'Swiss cloud storage',
    available: true,
  },
  {
    id: 'aws_s3',
    name: 'AWS S3',
    description: 'Amazon cloud storage',
    available: false,
  },
  {
    id: 'custom_s3',
    name: 'Custom S3',
    description: 'Self-hosted S3-compatible',
    available: false,
  },
];
