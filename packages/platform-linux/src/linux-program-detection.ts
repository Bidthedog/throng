import { NodeProgramDetection, type NodeProgramDetectionOptions } from '@throng/platform-node';

/** Program detection for Linux: the shared file-only search with this platform's rules (082 FR-014a). */
export class LinuxProgramDetection extends NodeProgramDetection {
  constructor(options: Omit<NodeProgramDetectionOptions, 'os'> = {}) {
    super({ ...options, os: 'linux' });
  }
}
