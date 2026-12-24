// /licenses/LICENSE.txt, /licenses/NOTICE.txt and /licenses/THIRD-PARTY-LICENSES.txt: the three files of the
// repository root as plain text. They are read when the site is built, so there is one copy of each, and a
// missing file stops the build instead of shipping a site without its license.
import type { APIRoute, GetStaticPaths } from 'astro';
import license from '../../../LICENSE?raw';
import notice from '../../../NOTICE?raw';
import thirdParty from '../../../THIRD-PARTY-LICENSES?raw';
import { LICENSE_FILES, type LicenseFile } from '@/components/shell';

const texts: Record<LicenseFile, string> = {
  LICENSE: license,
  NOTICE: notice,
  'THIRD-PARTY-LICENSES': thirdParty,
};

export const getStaticPaths = (() => LICENSE_FILES.map((file) => ({ params: { file } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) =>
  new Response(texts[params.file as LicenseFile], { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
