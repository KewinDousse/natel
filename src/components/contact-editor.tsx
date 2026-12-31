/**
 * ContactEditor — the contact page's edit form (DESIGN.md "Contact page"),
 * for a contact or a new one. The sections come in the reading view's order;
 * optional sections open on demand. The page owns the draft, save and dialogs.
 */

import { type ComponentProps, type Dispatch, useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/react";
import type { TranslationKey } from "@/i18n/setup";
import type { ContactDraft, ValidationErrors } from "@/lib/contact-edit";
import type { DraftAction } from "@/lib/draft-reducer";
import { cn } from "@/lib/utils";
import type { Contact } from "@/model/contact";
import { ContactEditorAdditions } from "./contact-editor-additions";
import { ContactEditorAddresses } from "./contact-editor-addresses";
import { ContactEditorBirthday } from "./contact-editor-birthday";
import { ContactEditorEmails } from "./contact-editor-emails";
import { ContactEditorIdentity } from "./contact-editor-identity";
import { EditRow, GroupsEditor } from "./contact-editor-parts";
import { ContactEditorPhones } from "./contact-editor-phones";
import { ContactEditorPhoto, type EditorPhoto } from "./contact-editor-photo";
import { Section, TypeSelect } from "./contact-fields";
import { fieldClass } from "./ui/button";
import { ErrorText } from "./ui/field";
import { GlobeIcon, NoteIcon, TagIcon, UsersIcon } from "./ui/icons";
import { PAGE_COLUMN } from "./ui/page-column";

/** Optional sections the form shows only once they have something, or are asked for. */
type Optional = "url" | "nickname" | "note";

function focusAddedField(field: HTMLElement | null | undefined) {
  // Keep new fields clear of the sticky edit bar.
  field?.scrollIntoView?.({ block: "center" });
  field?.focus({ preventScroll: true });
}

export function ContactEditor({
  contact,
  isNew,
  draft,
  dispatch,
  errors,
  onBlurValidate,
  groups,
  photo,
  unknownCount,
  onShowUnknown,
}: {
  contact: Contact;
  isNew: boolean;
  draft: ContactDraft;
  dispatch: Dispatch<DraftAction>;
  errors: ValidationErrors;
  onBlurValidate: () => void;
  /** The contact's groups as edited; none on a new contact. */
  groups: ComponentProps<typeof GroupsEditor> | null;
  photo: EditorPhoto;
  /** Properties of the card the page doesn't show, kept as they are. */
  unknownCount: number;
  onShowUnknown: () => void;
}) {
  const { t } = useI18n();
  const [opened, setOpened] = useState<Set<Optional>>(() => new Set());
  // What the card has shows at once; an empty section, once asked for.
  const shown = (section: Optional) =>
    opened.has(section) || contact.fields[section].length > 0 || draft[section].length > 0;
  const formRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // A new contact is typed at once, starting with its name.
  useEffect(() => {
    if (isNew) nameRef.current?.focus({ preventScroll: true });
  }, [isNew]);

  // A section asked for gets the focus, once it is on the page.
  const open = (section: Optional | "bday", sectionId: string) => {
    if (section === "bday") dispatch({ type: "ADD_BDAY" });
    else setOpened((current) => new Set(current).add(section));
    requestAnimationFrame(() => {
      const field = formRef.current?.querySelector<HTMLElement>(
        `#${sectionId} input, #${sectionId} textarea`,
      );
      focusAddedField(field);
    });
  };

  // A new number or address goes under the others, focused.
  const addRow = (field: "tel" | "email") => {
    dispatch({ type: field === "tel" ? "ADD_TEL" : "ADD_EMAIL" });
    requestAnimationFrame(() => {
      const inputs = formRef.current?.querySelectorAll<HTMLElement>(`#sec-${field} input`);
      focusAddedField(inputs?.[inputs.length - 1]);
    });
  };

  // A new address goes under the others, its street focused.
  const addAddress = () => {
    dispatch({ type: "ADD_ADR" });
    requestAnimationFrame(() => {
      const streets = formRef.current?.querySelectorAll<HTMLElement>(
        '#sec-adr input[autocomplete="address-line1"]',
      );
      focusAddedField(streets?.[streets.length - 1]);
    });
  };

  const additions: { label: TranslationKey; show: boolean; onClick: () => void }[] = [
    { label: "add_address", show: draft.adr.length === 0, onClick: addAddress },
    { label: "add_bday", show: draft.bday === null, onClick: () => open("bday", "sec-bday") },
    { label: "add_url", show: !shown("url"), onClick: () => open("url", "sec-url") },
    {
      label: "add_nickname",
      show: !shown("nickname"),
      onClick: () => open("nickname", "sec-nickname"),
    },
    { label: "add_note", show: !shown("note"), onClick: () => open("note", "sec-note") },
  ];

  return (
    <div ref={formRef} className={cn(PAGE_COLUMN, "pb-28 pt-6 lg:pt-10")}>
      <ContactEditorPhoto
        contact={contact}
        draft={draft}
        dispatch={dispatch}
        isNew={isNew}
        photo={photo}
      />

      <ContactEditorIdentity
        firstFieldRef={nameRef}
        draft={draft}
        dispatch={dispatch}
        errors={errors}
        onBlurValidate={onBlurValidate}
      />

      <div className="mt-8 space-y-6">
        <ContactEditorPhones fields={draft.tel} dispatch={dispatch} onAdd={() => addRow("tel")} />
        <ContactEditorEmails
          fields={draft.email}
          dispatch={dispatch}
          errors={errors}
          onBlurValidate={onBlurValidate}
          onAdd={() => addRow("email")}
        />
        {draft.adr.length > 0 && (
          <ContactEditorAddresses
            addresses={draft.adr}
            dispatch={dispatch}
            errors={errors}
            onAdd={addAddress}
          />
        )}
        {draft.bday !== null && (
          <ContactEditorBirthday
            birthday={draft.bday}
            dispatch={dispatch}
            errors={errors}
            onBlurValidate={onBlurValidate}
          />
        )}

        {groups !== null && (
          <Section icon={<UsersIcon />} title={t("s_groups")}>
            <GroupsEditor {...groups} />
          </Section>
        )}

        {shown("url") && (
          <Section id="sec-url" icon={<GlobeIcon />} title={t("s_url")}>
            <EditRow
              type={
                <TypeSelect
                  field="url"
                  aria-label={t("label_url_type")}
                  value={draft.urlType ?? ""}
                  label={contact.fields.urlField?.label}
                  onChange={(value) => dispatch({ type: "SET_URL_TYPE", value })}
                />
              }
            >
              <input
                type="url"
                inputMode="url"
                autoComplete="url"
                aria-label={t("label_url")}
                value={draft.url}
                onChange={(e) => dispatch({ type: "SET_URL", value: e.target.value })}
                onBlur={onBlurValidate}
                aria-invalid={errors.url !== undefined || undefined}
                aria-describedby={errors.url ? "err-url" : undefined}
                className={fieldClass("h-11")}
              />
            </EditRow>
            {errors.url && <ErrorText id="err-url">{t(errors.url as TranslationKey)}</ErrorText>}
          </Section>
        )}

        {shown("nickname") && (
          <Section id="sec-nickname" icon={<TagIcon />} title={t("s_nickname")}>
            <input
              type="text"
              aria-label={t("s_nickname")}
              value={draft.nickname}
              onChange={(e) => dispatch({ type: "SET_NICKNAME", value: e.target.value })}
              className={fieldClass("h-11")}
            />
          </Section>
        )}

        {shown("note") && (
          <Section id="sec-note" icon={<NoteIcon />} title={t("s_note")}>
            <textarea
              aria-label={t("s_note")}
              value={draft.note}
              onChange={(e) => dispatch({ type: "SET_NOTE", value: e.target.value })}
              className={fieldClass("min-h-[6rem] resize-y py-2.5 leading-relaxed")}
            />
          </Section>
        )}
      </div>

      <div className="mt-8 space-y-5">
        <ContactEditorAdditions options={additions.filter((option) => option.show)} />
        {unknownCount > 0 && (
          <p className="text-sm text-muted-foreground">
            <button
              type="button"
              onClick={onShowUnknown}
              className="rounded-sm underline decoration-input underline-offset-2 hover:text-foreground hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {unknownCount === 1
                ? t("preserved_fields_1")
                : t("preserved_fields", { n: String(unknownCount) })}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
