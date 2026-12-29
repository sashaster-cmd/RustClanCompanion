import type { ServerDto, UserDto } from '@shared/types';
import type { ApiClient } from '../lib/client';

export type ToastKind = 'ok' | 'error' | 'info';

export interface PageProps {
  client: ApiClient;
  user: UserDto;
  server: ServerDto;
  notify: (kind: ToastKind, text: string) => void;
  reloadKey: number;
}
