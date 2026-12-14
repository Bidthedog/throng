import {
  PROJECTS_CATEGORIES_LIST_METHOD,
  PROJECTS_CATEGORIES_RENAME_METHOD,
  PROJECTS_CATEGORIES_SET_MINIMISED_METHOD,
  PROJECTS_LIST_METHOD,
  PROJECTS_MOVE_METHOD,
  PROJECTS_SET_ACTIVE_METHOD,
  PROJECTS_SET_HIDDEN_METHOD,
  PROJECTS_SET_HTML_SAFE_SOURCES_METHOD,
  PROJECTS_SET_SEARCH_EXCLUDES_METHOD,
  PROJECTS_UPDATE_METHOD,
} from './projects.js';
import {
  SUBWORKSPACE_LIST_METHOD,
  SUBWORKSPACE_RECOLOUR_METHOD,
  SUBWORKSPACE_RENAME_METHOD,
} from './subworkspaces.js';
import { WORKSPACE_LOAD_METHOD, WORKSPACE_LOAD_SUBS_METHOD, WORKSPACE_SUMMARY_METHOD } from './workspace.js';
import { FILEOP_UNDO_GET_METHOD } from './fileop-undo.js';

/**
 * The renderer's daemon calls that are safe to send a second time after the first timed out (#860).
 *
 * A timed-out call may still have run: the daemon was only slow. So only a call whose second run leaves the store as
 * one run would is repeated — a read, or a write that SETS a value. A create would make a second item and a delete
 * would answer "not found" for a delete that worked, so neither is here. Nor is anything sent in quick succession,
 * where a repeated older call could land after a newer one and undo it: the background layout saves, and the
 * reorders, which a user makes drag after drag.
 */
export const RETRY_SAFE_METHODS: ReadonlySet<string> = new Set([
  PROJECTS_LIST_METHOD,
  PROJECTS_UPDATE_METHOD,
  PROJECTS_SET_ACTIVE_METHOD,
  PROJECTS_SET_HIDDEN_METHOD,
  PROJECTS_SET_SEARCH_EXCLUDES_METHOD,
  PROJECTS_SET_HTML_SAFE_SOURCES_METHOD,
  PROJECTS_CATEGORIES_LIST_METHOD,
  PROJECTS_CATEGORIES_RENAME_METHOD,
  PROJECTS_CATEGORIES_SET_MINIMISED_METHOD,
  PROJECTS_MOVE_METHOD,
  SUBWORKSPACE_LIST_METHOD,
  SUBWORKSPACE_RENAME_METHOD,
  SUBWORKSPACE_RECOLOUR_METHOD,
  WORKSPACE_LOAD_METHOD,
  WORKSPACE_LOAD_SUBS_METHOD,
  WORKSPACE_SUMMARY_METHOD,
  FILEOP_UNDO_GET_METHOD,
]);
