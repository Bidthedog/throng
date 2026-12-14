/** Dependency-injection tokens for the daemon composition root (Principle IX). */
export const DAEMON_TYPES = {
  DaemonSettings: Symbol.for('throng:IDaemonSettings'),
  PersistenceSettings: Symbol.for('throng:IPersistenceSettings'),
  PlatformInfo: Symbol.for('throng:IPlatformInfo'),
  UserContext: Symbol.for('throng:IUserContext'),
  Database: Symbol.for('throng:ThrongDatabase'),
  ProjectStore: Symbol.for('throng:IProjectStore'),
  // Project categories (046).
  ProjectCategoryStore: Symbol.for('throng:IProjectCategoryStore'),
  ProjectCategoryService: Symbol.for('throng:ProjectCategoryService'),
  RpcRouter: Symbol.for('throng:RpcRouter'),
  IpcServer: Symbol.for('throng:IpcServer'),
  // Terminal layer (005 Phase C).
  PtyHost: Symbol.for('throng:IPtyHost'),
  DirectoryLock: Symbol.for('throng:IDirectoryLock'),
  TerminalEvents: Symbol.for('throng:TerminalEvents'),
  TerminalLockManager: Symbol.for('throng:TerminalLockManager'),
  TerminalService: Symbol.for('throng:TerminalService'),
  // 082 FR-014: the confirmed external-program map the UI sends.
  ExternalPrograms: Symbol.for('throng:ExternalProgramResolver'),
  /** 082 FR-019: the shells this component started, read by the startup sweep. */
  OwnedShells: Symbol.for('throng:OwnedShellLedger'),
  /** 082 FR-026: owner-only endpoints. */
  EndpointSecurity: Symbol.for('throng:IEndpointSecurity'),
  /** Whether this component runs elevated: an elevated one serves elevated clients only (#880). */
  Elevation: Symbol.for('throng:IElevationState'),
} as const;
