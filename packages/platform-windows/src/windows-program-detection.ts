import { NodeProgramDetection, type NodeProgramDetectionOptions } from '@throng/platform-node';

/** Program detection for Windows: the shared file-only search with this platform's rules (082 FR-014a). */
export class WindowsProgramDetection extends NodeProgramDetection {
  constructor(options: Omit<NodeProgramDetectionOptions, 'os'> = {}) {
    super({ ...options, os: 'win32' });
  }
}
