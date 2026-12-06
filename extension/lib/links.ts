/** Where Deliberate is published. */
export const REPO_URL = 'https://github.com/biplob004/deliberate';
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
export const INSTALL_GUIDE_URL = `${REPO_URL}/blob/main/INSTALL.md`;

const download = (file: string) => `${REPO_URL}/releases/latest/download/${file}`;

interface UADataLike {
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{ architecture?: string }>;
}

/**
 * The companion download for this computer, and how to run it. Release file
 * names come from .github/workflows/release.yml.
 */
export async function companionDownload(): Promise<{ url: string; steps: string[] }> {
  const ua = (navigator as Navigator & { userAgentData?: UADataLike }).userAgentData;
  const platform = (ua?.platform ?? navigator.platform).toLowerCase();
  let arch = '';
  try {
    arch = (await ua?.getHighEntropyValues?.(['architecture']))?.architecture ?? '';
  } catch {
    /* not available: assume x86 */
  }
  const arm = arch === 'arm';

  if (platform.startsWith('win')) {
    return {
      url: download('deliberate-companion-windows-x64.exe'),
      steps: [
        'Download the companion and open it.',
        'If Windows says it protected your PC, click "More info", then "Run anyway".',
      ],
    };
  }
  if (platform.startsWith('mac')) {
    return {
      url: download(`deliberate-companion-macos-${arm ? 'arm64' : 'x64'}.zip`),
      steps: [
        'Download the companion and open the zip.',
        'Right-click "deliberate-companion" and choose Open (macOS asks once because the app isn\'t signed).',
      ],
    };
  }
  return {
    url: download(`deliberate-companion-linux-${arm ? 'arm64' : 'x64'}.tar.gz`),
    steps: [
      'Download the companion and extract it.',
      'Run "deliberate-companion" (in a file manager: right-click → Run, or double-click if allowed).',
    ],
  };
}
