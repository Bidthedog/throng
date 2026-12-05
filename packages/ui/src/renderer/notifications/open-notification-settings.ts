/**
 * Open Preferences at Settings → Notifications, the group unfolded and its heading at the top of the view (083 FR-036).
 * The one route there: the Notifications panel's cog and the panel-limit warning's link both call it.
 */
export function openNotificationSettings(): void {
  window.throng?.openPreferences?.('settings', 'Notifications');
}
