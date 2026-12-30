/** Where the system's own programs are, for a search path that names no usable folder: an empty one means the working folder. */
const SYSTEM_PATH = '/usr/local/bin:/usr/bin:/bin';

/**
 * Leaves only absolute folders on this process's search path. On Linux Electron opens files, folders and addresses with
 * the desktop's opener, looked up by name, and runs it in the folder of the item: a relative or empty entry would look
 * for it there.
 *
 * Returns the search path as the user's session set it, to spread over the environment of whatever works for the user
 * and not for throng: the terminals, the daemon that starts them, and a throng started in place of this one.
 */
export function keepAbsoluteSearchPath(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): { readonly PATH?: string } {
  if (platform !== 'linux' || env.PATH === undefined) return {};
  const session = { PATH: env.PATH };
  env.PATH = session.PATH.split(':').filter((folder) => folder.startsWith('/')).join(':') || SYSTEM_PATH;
  return session;
}
