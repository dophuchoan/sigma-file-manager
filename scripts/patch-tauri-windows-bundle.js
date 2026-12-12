import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const packagePath = require.resolve('@choochmeque/tauri-windows-bundle/package.json');
const cliPath = packagePath.replace(/package\.json$/, 'dist/cli.js');

let cliSource = readFileSync(cliPath, 'utf8');

const originalExecutableName = `function executableName(config) {
    return \`\${config.displayName.replace(/\\s+/g, '')}.exe\`;
}`;
const patchedExecutableName = `function executableName(config) {
    return config.executable || \`\${config.displayName.replace(/\\s+/g, '')}.exe\`;
}`;

if (!cliSource.includes(patchedExecutableName)) {
  if (!cliSource.includes(originalExecutableName)) {
    throw new Error('Could not patch tauri-windows-bundle executableName().');
  }

  cliSource = cliSource.replace(originalExecutableName, patchedExecutableName);
}

// Custom versions look like 2.3.1-custom.19. The bundle's
// toFourPartVersion splits on '.' and would emit the invalid MSIX
// quad "2.3.1-custom.19", failing MakeAppx. Map the custom build
// number to the fourth numeric part: 2.3.1.19.
const originalToFourPart = `function toFourPartVersion(version) {
    const parts = version.split('.');
    while (parts.length < 4)
        parts.push('0');
    return parts.slice(0, 4).join('.');
}`;
const patchedToFourPart = `function toFourPartVersion(version) {
    const match = /^(\\d+)\\.(\\d+)\\.(\\d+)(?:-custom\\.(\\d+))?/.exec(version);
    if (match) {
        return [match[1], match[2], match[3], match[4] || '0'].join('.');
    }
    const parts = version.replace(/[^0-9.]/g, '').split('.').filter(Boolean);
    while (parts.length < 4)
        parts.push('0');
    return parts.slice(0, 4).join('.');
}`;

if (!cliSource.includes(patchedToFourPart)) {
  if (!cliSource.includes(originalToFourPart)) {
    throw new Error('Could not patch tauri-windows-bundle toFourPartVersion().');
  }

  cliSource = cliSource.replace(originalToFourPart, patchedToFourPart);
}

writeFileSync(cliPath, cliSource);
