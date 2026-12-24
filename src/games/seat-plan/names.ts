// The teams of the office, in both languages. An instance holds places in this list, so the order is part of every
// board that was ever played: add names at the end only.
import type { Lang } from '@/i18n';

export const names: Record<Lang, readonly string[]> = {
  en: [
    'Design',
    'Sales',
    'Data',
    'Legal',
    'Finance',
    'Support',
    'Research',
    'Press',
    'People',
    'Supply',
    'Security',
    'Training',
    'Quality',
    'Planning',
    'Product',
    'Events',
  ],
  ko: [
    '디자인',
    '영업',
    '데이터',
    '법무',
    '재무',
    '고객지원',
    '연구',
    '홍보',
    '인사',
    '구매',
    '보안',
    '교육',
    '품질',
    '기획',
    '제품',
    '행사',
  ],
};
