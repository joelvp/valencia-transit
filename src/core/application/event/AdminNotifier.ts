/** Sends an operational message to the admin. Implementations must not let failures escape callers' control. */
export interface AdminNotifier {
  notify(message: string): Promise<void>;
}
