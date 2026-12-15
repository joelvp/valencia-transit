export class CallbackDataTooLongError extends Error {
  constructor(
    readonly data: string,
    readonly bytes: number,
    readonly limit: number,
  ) {
    super(`Telegram callback_data is ${bytes} bytes (limit ${limit}): ${data}`);
    this.name = "CallbackDataTooLongError";
  }
}
