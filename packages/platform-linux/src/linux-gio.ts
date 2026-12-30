/**
 * The few GIO calls the default file manager needs (#932), in process through koffi: which program opens folders, a
 * D-Bus method call, and starting that program on a file. Electron already has GIO loaded, so nothing new is required
 * of the machine, and no helper program is started to ask. Loaded once, on first use.
 *
 * A D-Bus call can be a dialog the user leaves open for an hour. It therefore holds no thread: a blocking call on
 * Node's pool would take one of its few threads for that long and keep throng from quitting. The call is started on a
 * context of its own, and a timer looks for the answer while one is outstanding.
 */
import { createRequire } from 'node:module';
import { logCaught } from '@throng/core';

const require = createRequire(import.meta.url);

const G_BUS_TYPE_SESSION = 2;
const G_APP_INFO_CREATE_SUPPORTS_URIS = 2;
/** GIO's "no timeout". */
const FOREVER = 2_147_483_647;
/** How often an outstanding call is looked at. Below what a person notices after pressing a dialog's button. */
const POLL_MS = 40;

/** The program registered for `inode/directory`. */
export interface FolderApp {
  /** `org.kde.dolphin.desktop` */
  readonly id: string;
  /** The program its desktop entry starts: often a bare name, and not always the file manager itself. */
  readonly executable: string;
  /** What follows the program in the entry's command, quoting and field codes (`%U`) included. */
  readonly args: string;
  /** Whether it runs in a terminal. */
  readonly terminal: boolean;
  readonly categories: readonly string[];
}

export interface DbusCall {
  readonly bus: string;
  readonly path: string;
  readonly iface: string;
  readonly method: string;
  /** The arguments, as GVariant text: `('org.example.Name',)`. */
  readonly args?: string;
  /** Absent waits for as long as it takes, for a call that shows a dialog. */
  readonly timeoutMs?: number;
}

/** What {@link LinuxGio} offers, so the rules above it can be tested without a desktop. */
export interface Gio {
  defaultFolderApp(): FolderApp | null;
  /** The reply's values, or null when the call failed. */
  call(request: DbusCall): Promise<readonly unknown[] | null>;
  /**
   * Starts `executable`, an absolute path, on `uri`, the way the desktop starts a program from its menu. `args` is read
   * as a desktop entry's command is; the file goes where its field code is, or last when it has none.
   */
  launch(executable: string, args: string, uri: string): boolean;
}

/**
 * A desktop entry's command as its program and the rest. GIO's own answer for the program stops at the first space, inside
 * quotes too.
 */
function splitCommand(command: string): { executable: string; args: string } | null {
  const first = /^\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|((?:[^\s"'\\]|\\.)+))(?=\s|$)/.exec(command);
  if (first === null) return null;
  const executable = first[2] ?? (first[1] ?? first[3] ?? '').replace(/\\(.)/g, '$1');
  return executable === '' ? null : { executable, args: command.slice(first[0].length).trim() };
}

type Native = (...args: unknown[]) => unknown;
interface KoffiModule {
  load(path: string): { func(signature: string): Native };
  proto(signature: string): unknown;
  pointer(type: unknown): unknown;
  register(callback: (...args: unknown[]) => unknown, type: unknown): unknown;
  unregister(callback: unknown): void;
}

function bind() {
  const koffi = require('koffi') as KoffiModule;
  const gio = koffi.load('libgio-2.0.so.0');
  const glib = koffi.load('libglib-2.0.so.0');
  const gobject = koffi.load('libgobject-2.0.so.0');
  const ready = koffi.proto('void ThrongGioReady(void *source, void *result, void *data)');
  return {
    koffi,
    readyPointer: koffi.pointer(ready),
    defaultFor: gio.func('void *g_app_info_get_default_for_type(const char *type, int uris)'),
    appId: gio.func('const char *g_app_info_get_id(void *app)'),
    appCommand: gio.func('const char *g_app_info_get_commandline(void *app)'),
    appBoolean: gio.func('int g_desktop_app_info_get_boolean(void *app, const char *key)'),
    appCategories: gio.func('const char *g_desktop_app_info_get_categories(void *app)'),
    appFrom: gio.func('void *g_app_info_create_from_commandline(const char *command, const char *name, int flags, void *error)'),
    appLaunch: gio.func('int g_app_info_launch_uris(void *app, void *uris, void *context, void *error)'),
    busGet: gio.func('void *g_bus_get_sync(int type, void *cancellable, void *error)'),
    exitOnClose: gio.func('void g_dbus_connection_set_exit_on_close(void *connection, int exit)'),
    busCall: gio.func(
      'void g_dbus_connection_call(void *connection, const char *bus, const char *path, const char *iface, const char *method, void *args, void *replyType, int flags, int timeout, void *cancellable, ThrongGioReady *ready, void *data)',
    ),
    busFinish: gio.func('void *g_dbus_connection_call_finish(void *connection, void *result, void *error)'),
    contextNew: glib.func('void *g_main_context_new()'),
    contextPush: glib.func('void g_main_context_push_thread_default(void *context)'),
    contextPop: glib.func('void g_main_context_pop_thread_default(void *context)'),
    contextIterate: glib.func('int g_main_context_iteration(void *context, int block)'),
    strdup: glib.func('void *g_strdup(const char *text)'),
    free: glib.func('void g_free(void *memory)'),
    listAppend: glib.func('void *g_list_append(void *list, void *data)'),
    listFree: glib.func('void g_list_free(void *list)'),
    parse: glib.func('void *g_variant_parse(void *type, const char *text, void *limit, void *end, void *error)'),
    typeOf: glib.func('const char *g_variant_get_type_string(void *value)'),
    count: glib.func('size_t g_variant_n_children(void *value)'),
    child: glib.func('void *g_variant_get_child_value(void *value, size_t index)'),
    inner: glib.func('void *g_variant_get_variant(void *value)'),
    asString: glib.func('const char *g_variant_get_string(void *value, void *length)'),
    asUint: glib.func('uint32_t g_variant_get_uint32(void *value)'),
    asBool: glib.func('int g_variant_get_boolean(void *value)'),
    unrefVariant: glib.func('void g_variant_unref(void *value)'),
    unrefObject: gobject.func('void g_object_unref(void *object)'),
  };
}
type Bound = ReturnType<typeof bind>;

let bound: Bound | null | undefined;
function native(): Bound | null {
  if (bound !== undefined) return bound;
  try {
    bound = bind();
  } catch (error) {
    logCaught('linux-gio: load GIO through koffi', error);
    bound = null;
  }
  return bound;
}

/** A GVariant as plain values. Types no caller here reads come back undefined. Takes ownership of `value`. */
function decode(n: Bound, value: unknown): unknown {
  try {
    const type = String(n.typeOf(value));
    const children = (): unknown[] =>
      Array.from({ length: Number(n.count(value)) }, (_, index) => decode(n, n.child(value, index)));
    switch (type[0]) {
      case 's':
      case 'o':
      case 'g':
        return String(n.asString(value, null));
      case 'u':
        return Number(n.asUint(value));
      case 'b':
        return Number(n.asBool(value)) !== 0;
      case 'v':
        return decode(n, n.inner(value));
      case 'a':
        return type.startsWith('a{') ? Object.fromEntries(children() as [string, unknown][]) : children();
      case '(':
      case '{':
        return children();
      default:
        return undefined;
    }
  } finally {
    n.unrefVariant(value);
  }
}

export class LinuxGio implements Gio {
  private context: unknown;
  private connection: unknown;
  private outstanding = 0;
  private timer: NodeJS.Timeout | undefined;

  defaultFolderApp(): FolderApp | null {
    const n = native();
    const app = n?.defaultFor('inode/directory', 0);
    if (!n || !app) return null;
    try {
      const id = n.appId(app) as string | null;
      const command = splitCommand((n.appCommand(app) as string | null) ?? '');
      if (!id || !command) return null;
      const categories = ((n.appCategories(app) as string | null) ?? '').split(';').filter((c) => c !== '');
      return { id, ...command, terminal: Number(n.appBoolean(app, 'Terminal')) !== 0, categories };
    } finally {
      n.unrefObject(app);
    }
  }

  launch(executable: string, args: string, uri: string): boolean {
    const n = native();
    if (!n) return false;
    // GIO adds a `%u` of its own after the arguments; it expands to nothing once an earlier code has taken the file.
    const app = n.appFrom(`'${executable.replaceAll("'", "'\\''")}' ${args}`, null, G_APP_INFO_CREATE_SUPPORTS_URIS, null);
    if (!app) return false;
    const text = n.strdup(uri);
    const list = n.listAppend(null, text);
    try {
      return Number(n.appLaunch(app, list, null, null)) !== 0;
    } finally {
      n.listFree(list);
      n.free(text);
      n.unrefObject(app);
    }
  }

  async call(request: DbusCall): Promise<readonly unknown[] | null> {
    const n = native();
    const connection = n && this.connect(n);
    if (!n || !connection) return null;
    const args = request.args === undefined ? null : n.parse(null, request.args, null, null, null);
    if (request.args !== undefined && !args) throw new Error(`not a GVariant: ${request.args}`);
    return new Promise((resolve) => {
      const callback = n.koffi.register((source, result) => {
        const reply = n.busFinish(source, result, null);
        // Not here: this is still running inside the callback being released.
        setImmediate(() => n.koffi.unregister(callback));
        this.settled();
        resolve(reply ? (decode(n, reply) as unknown[]) : null);
      }, n.readyPointer);
      n.contextPush(this.context);
      try {
        n.busCall(
          connection, request.bus, request.path, request.iface, request.method, args, null, 0,
          request.timeoutMs ?? FOREVER, null, callback, null,
        );
      } finally {
        n.contextPop(this.context);
        if (args) n.unrefVariant(args);
      }
      this.started(n);
    });
  }

  private connect(n: Bound): unknown {
    if (this.connection) return this.connection;
    this.context ??= n.contextNew();
    this.connection = n.busGet(G_BUS_TYPE_SESSION, null, null);
    // GIO's default ends the process with the bus, and the user's unsaved work with it.
    if (this.connection) n.exitOnClose(this.connection, 0);
    return this.connection;
  }

  private started(n: Bound): void {
    this.outstanding += 1;
    if (this.timer !== undefined) return;
    this.timer = setInterval(() => {
      while (Number(n.contextIterate(this.context, 0)) !== 0);
    }, POLL_MS);
    // An open dialog is no reason to keep throng running.
    this.timer.unref();
  }

  private settled(): void {
    this.outstanding -= 1;
    if (this.outstanding > 0) return;
    clearInterval(this.timer);
    this.timer = undefined;
  }
}
