import { Option } from "effect";

import { m } from "#app/paraglide/messages";
import type { FileFilter } from "#core/host/dialogs";

import { describe } from "./describe";
import type { Services } from "./services";
import { downloadBytes } from "./ui/landing/download";
import { toasts } from "./ui/primitives";

// A book out to Word and the template Word writes a book in, for the round
// trip the import dialog brings back. Both are made by kitchen's docx module
// on the click, never committed, and saved the way the project zip and the
// diagnostics are: a save dialog and the host's disk on desktop, a download
// on the Web.

const DOCX_FILTERS = [{ name: "Word document", extensions: ["docx"] }] as const;
const DOTX_FILTERS = [{ name: "Word template", extensions: ["dotx"] }] as const;
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const DOTX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.template";

/** Where it went: the path on desktop, nothing to add on the Web; none when the person cancelled. */
const save = async (
  services: Services,
  fileName: string,
  make: () => Promise<Uint8Array>,
  filters: readonly FileFilter[],
  type: string,
): Promise<Option.Option<{ readonly message?: string }>> => {
  const nativeDisk = services.hostInfo.capabilities().nativeDisk;
  const destination = nativeDisk
    ? await services.run(
        services.dialogs.pickSaveFile(m.command_save_name({ name: fileName }), fileName, filters),
      )
    : Option.none<string>();
  if (nativeDisk && Option.isNone(destination)) return Option.none();
  const bytes = await make();
  if (Option.isSome(destination)) {
    await services.run(services.fileSystem.writeFile(destination.value, bytes));
    return Option.some({ message: destination.value });
  }
  downloadBytes(fileName, bytes, type);
  return Option.some({});
};

const loadDocx = async () => (await import("#platform/web/docx")).loadDocx();

export const exportBookToWord = async (
  services: Services,
  bookId: string,
  usfm: string,
  direction: "ltr" | "rtl",
): Promise<void> => {
  const fileName = `${bookId}.docx`;
  let unsupported: readonly { readonly at: string; readonly what: string }[] = [];
  try {
    const where = await save(
      services,
      fileName,
      async () => {
        const out = (await loadDocx()).exportBook(usfm, { rtl: direction === "rtl" });
        unsupported = out.unsupported;
        return out.docx;
      },
      DOCX_FILTERS,
      DOCX_TYPE,
    );
    if (Option.isNone(where)) return;
    if (unsupported.length === 0) {
      toasts.success({ title: m.command_exported_name({ name: fileName }), ...where.value });
      return;
    }
    toasts.info({
      title: m.word_export_unsupported({ count: unsupported.length, name: fileName }),
      message: unsupported.map((u) => `${u.at}: ${u.what}`).join("; "),
      autoClose: false,
    });
  } catch (cause) {
    toasts.error({
      title: m.command_could_not_export_name({ name: fileName }),
      message: describe(cause),
    });
  }
};

export const saveWordTemplate = async (services: Services): Promise<void> => {
  const fileName = "USFM.dotx";
  try {
    const where = await save(
      services,
      fileName,
      async () => (await loadDocx()).template(),
      DOTX_FILTERS,
      DOTX_TYPE,
    );
    if (Option.isSome(where))
      toasts.success({ title: m.command_exported_name({ name: fileName }), ...where.value });
  } catch (cause) {
    toasts.error({
      title: m.command_could_not_export_name({ name: fileName }),
      message: describe(cause),
    });
  }
};
