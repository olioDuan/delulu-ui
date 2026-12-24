"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Link2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { EASE_ENTER, EASE_EXIT, EASE_TRAVEL, T_ENTER, T_EXIT, T_TRAVEL } from "@/lib/motion-tokens";

export type ShareRole = "view" | "edit";

export interface ShareMember {
  id: string;
  name: string;
  /** The owner's role is fixed and has no menu. */
  role: ShareRole | "owner";
}

export interface ShareAccessPopoverProps {
  /** The document name. The heading reads "Share" followed by this. */
  title: string;
  defaultMembers: ShareMember[];
  onMembersChange?: (members: ShareMember[]) => void;
  /** Called with the emails that were just invited and the role they got. */
  onInvite?: (emails: string[], role: ShareRole) => void;
  /** Turns an invited email into a display name. The default capitalizes the part before the @. */
  resolveName?: (email: string) => string;
  /** What Copy link writes to the clipboard. Defaults to the current address. */
  link?: string;
  onCopyLink?: () => void;
  className?: string;
}

const ROLE_LABEL: Record<ShareRole, string> = { view: "Can view", edit: "Can edit" };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CLEAR_AFTER = 220;
const COPIED_FOR = 1600;
const FRESH_FOR = 1800;
const ROLE_CHECK_FOR = 1200;

const nameFrom = (email: string) =>
  email.split("@")[0].split(/[._-]+/).filter(Boolean).map(part => part[0].toUpperCase() + part.slice(1)).join(" ") || email;
const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]?.toUpperCase()).join("");

interface MenuState {
  id: string;
  top: number;
  focus: boolean;
}

function RoleTrigger({ label, open, onOpen, name }: {
  label: string;
  open: boolean;
  onOpen: (button: HTMLButtonElement, trusted: boolean, keyboard?: boolean) => void;
  name: string;
}) {
  return (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={`${name}: ${label}`}
      onClick={event => onOpen(event.currentTarget, event.nativeEvent.isTrusted)}
      onKeyDown={event => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        onOpen(event.currentTarget, true, true);
      }}
      className="dl-focus-ring -mr-1 flex h-7 shrink-0 items-center gap-0.5 rounded-[10px] px-1 text-[13px] leading-[18px] text-dl-ink-muted transition-colors duration-dl-press ease-dl-press hover:text-dl-ink-primary data-[open=true]:text-dl-ink-primary"
      data-open={open}
    >
      {label}
      <ChevronDown className="size-[13px]" strokeWidth={2} aria-hidden="true" />
    </button>
  );
}

function RoleMenu({ menu, value, removable, onPick, onClose, reduced }: {
  menu: MenuState;
  value: ShareRole;
  removable: boolean;
  onPick: (choice: ShareRole | "remove") => void;
  onClose: () => void;
  reduced: boolean;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const [hot, setHot] = useState<string | null>(null);
  const choices: { id: ShareRole | "remove"; label: string }[] = [
    { id: "view", label: ROLE_LABEL.view },
    { id: "edit", label: ROLE_LABEL.edit },
    ...(removable ? [{ id: "remove" as const, label: "Remove" }] : []),
  ];

  useEffect(() => {
    if (menu.focus) refs.current[choices.findIndex(choice => choice.id === value)]?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    const at = refs.current.findIndex(node => node === document.activeElement);
    const move = (to: number) => {
      event.preventDefault();
      refs.current[(to + choices.length) % choices.length]?.focus();
    };
    if (event.key === "ArrowDown") move(at + 1);
    else if (event.key === "ArrowUp") move(at - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(choices.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Tab") onClose();
  }

  return (
    <motion.div
      role="menu"
      aria-label="Access"
      data-role-menu=""
      onKeyDown={onKeyDown}
      className="absolute right-4 z-30 w-[148px] origin-top-right rounded-[14px] bg-dl-canvas p-1 shadow-dl-overlay-float dark:bg-dl-surface"
      style={{ top: menu.top }}
      initial={{ opacity: 0, y: reduced ? 0 : -4, scale: reduced ? 1 : 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: T_ENTER, ease: EASE_ENTER } }}
      exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
    >
      {choices.map((choice, index) => {
        const checked = choice.id === value;
        const radio = choice.id !== "remove";
        return (
          <button
            key={choice.id}
            ref={node => {
              refs.current[index] = node;
            }}
            type="button"
            role={radio ? "menuitemradio" : "menuitem"}
            aria-checked={radio ? checked : undefined}
            tabIndex={-1}
            onClick={() => onPick(choice.id)}
            onPointerEnter={() => setHot(choice.id)}
            onPointerLeave={() => setHot(null)}
            className={cn(
              "dl-focus-ring flex h-[34px] w-full items-center justify-between rounded-[10px] px-2.5 text-left text-[14px] leading-5 tracking-[-0.08px] transition-colors duration-dl-press ease-dl-press focus-visible:bg-dl-subtle",
              hot === choice.id ? "bg-dl-subtle" : "bg-transparent",
              choice.id === "remove" ? "text-dl-danger" : "text-dl-ink-primary",
            )}
          >
            {choice.label}
            {checked && <Check className="size-[15px]" strokeWidth={2.2} aria-hidden="true" />}
          </button>
        );
      })}
    </motion.div>
  );
}

export function ShareAccessPopover({
  title,
  defaultMembers,
  onMembersChange,
  onInvite,
  resolveName = nameFrom,
  link,
  onCopyLink,
  className,
}: ShareAccessPopoverProps) {
  const reduced = useReducedMotion();
  const uid = useId();
  const card = useRef<HTMLDivElement>(null);
  const [members, setMembers] = useState(defaultMembers);
  const [chips, setChips] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [inviteRole, setInviteRole] = useState<ShareRole>("edit");
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [changed, setChanged] = useState<string | null>(null);
  const changedTimer = useRef<number | undefined>(undefined);
  const [note, setNote] = useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => {
    timers.current.forEach(window.clearTimeout);
    window.clearTimeout(changedTimer.current);
  }, []);
  const later = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));

  function commitMembers(next: ShareMember[]) {
    setMembers(next);
    onMembersChange?.(next);
  }

  function commitChip() {
    const email = draft.trim().replace(/,$/, "");
    if (!email) return true;
    if (!EMAIL.test(email)) {
      setInvalid(true);
      return false;
    }
    setChips(prev => (prev.includes(email) ? prev : [...prev, email]));
    setDraft("");
    setInvalid(false);
    return true;
  }

  function invite() {
    const emails = [...chips];
    if (!emails.length) return;
    const added = emails.map<ShareMember>(email => ({ id: `${uid}-${email}`, name: resolveName(email), role: inviteRole }));
    commitMembers([...added, ...members]);
    onInvite?.(emails, inviteRole);
    setNote(`${added.map(member => member.name).join(", ")} added`);
    setFresh(added.map(member => member.id));
    later(FRESH_FOR, () => setFresh([]));
    later(CLEAR_AFTER, () => setChips([]));
  }

  function copyLink(trusted: boolean) {
    if (trusted) {
      const target = link ?? (typeof location === "undefined" ? "" : location.href);
      navigator.clipboard?.writeText(target).catch(() => {});
    }
    onCopyLink?.();
    setCopied(true);
    setNote("Link copied");
    later(COPIED_FOR, () => setCopied(false));
  }

  function closeMenu() {
    if (menu?.focus) trigger.current?.focus();
    setMenu(null);
  }

  function openMenu(id: string, button: HTMLButtonElement, trusted: boolean, keyboard = false) {
    if (menu?.id === id && !keyboard) return setMenu(null);
    if (menu?.id === id) return;
    trigger.current = button;
    const frame = card.current;
    if (!frame) return;
    const scale = frame.getBoundingClientRect().width / frame.offsetWidth || 1;
    const top = (button.getBoundingClientRect().bottom - frame.getBoundingClientRect().top) / scale + 4;
    setMenu({ id, top, focus: trusted });
  }

  function pick(choice: ShareRole | "remove") {
    if (!menu) return;
    const { id } = menu;
    closeMenu();
    if (id === "invite") {
      if (choice !== "remove") setInviteRole(choice);
      return;
    }
    if (choice === "remove") {
      const gone = members.find(member => member.id === id);
      commitMembers(members.filter(member => member.id !== id));
      if (gone) setNote(`${gone.name} removed`);
    } else {
      const target = members.find(member => member.id === id);
      commitMembers(members.map(member => (member.id === id && member.role !== "owner" ? { ...member, role: choice } : member)));
      if (target && target.role !== choice) {
        setNote(`${target.name} set to ${ROLE_LABEL[choice]}`);
        setChanged(id);
        window.clearTimeout(changedTimer.current);
        changedTimer.current = window.setTimeout(() => setChanged(null), ROLE_CHECK_FOR);
      }
    }
  }

  useEffect(() => {
    if (!menu) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest("[data-role-menu], [aria-haspopup=menu]")) setMenu(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [menu]);

  const menuMember = menu && menu.id !== "invite" ? members.find(member => member.id === menu.id) : undefined;
  const menuValue: ShareRole = menu?.id === "invite" ? inviteRole : menuMember?.role === "view" ? "view" : "edit";
  const ready = chips.length > 0;
  const travel = reduced ? { duration: 0 } : { duration: T_TRAVEL, ease: EASE_TRAVEL };

  return (
    <div
      ref={card}
      data-share-card=""
      className={cn("relative w-[340px] max-w-full rounded-[16px] bg-dl-canvas px-4 pt-3.5 pb-2.5 shadow-dl-overlay-float dark:bg-dl-surface", className)}
      onKeyDown={event => {
        if (event.key === "Escape" && menu) {
          event.stopPropagation();
          closeMenu();
        }
      }}
    >
      <div className="flex h-[34px] items-center justify-between gap-3">
        <h2 className="truncate text-[16px] leading-[22px] font-semibold tracking-[-0.25px] text-dl-ink-primary">Share {title}</h2>
        <button
          type="button"
          onClick={event => copyLink(event.nativeEvent.isTrusted)}
          className={cn(
            "dl-focus-ring grid h-8 w-[106px] shrink-0 place-items-center rounded-[10px] text-[14px] leading-5 font-medium tracking-[-0.08px] transition-[background-color,color,transform] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97]",
            copied ? "bg-dl-success text-white" : "bg-dl-subtle text-dl-ink-primary hover:bg-dl-hover",
          )}
        >
          <span className={cn("flex items-center gap-1.5 [grid-area:1/1]", copied && "invisible")}>
            <Link2 className="size-[15px]" strokeWidth={2} aria-hidden="true" />
            Copy link
          </span>
          <span className={cn("flex items-center gap-1.5 [grid-area:1/1]", !copied && "invisible")} aria-hidden={!copied}>
            <Check className="size-[15px]" strokeWidth={2.4} aria-hidden="true" />
            Copied
          </span>
        </button>
      </div>

      <div className="mt-3 flex min-h-11 items-center gap-1.5 rounded-[14px] bg-dl-subtle p-[5px]">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1" onClick={event => event.target === event.currentTarget && field.current?.focus()}>
          {chips.map(email => (
            <span key={email} data-chip="" className="flex h-[30px] max-w-full items-center gap-1.5 rounded-[10px] bg-dl-canvas pr-1.5 pl-[9px] text-[14px] leading-[18px] tracking-[-0.08px] text-dl-ink-primary shadow-dl-border-rest dark:bg-dl-hover">
              <span className="truncate">{email}</span>
              <button
                type="button"
                aria-label={`Remove ${email}`}
                onClick={() => setChips(prev => prev.filter(item => item !== email))}
                className="dl-focus-ring grid size-4 shrink-0 place-items-center rounded text-dl-ink-faint transition-colors duration-dl-press hover:text-dl-ink-primary"
              >
                <X className="size-3" strokeWidth={2.2} aria-hidden="true" />
              </button>
            </span>
          ))}
          <input
            ref={field}
            value={draft}
            onChange={event => {
              setDraft(event.target.value);
              setInvalid(false);
            }}
            onKeyDown={event => {
              if (event.key === "Enter" || event.key === ",") {
                event.preventDefault();
                commitChip();
              } else if (event.key === "Backspace" && !draft && chips.length) setChips(prev => prev.slice(0, -1));
            }}
            onBlur={() => EMAIL.test(draft.trim()) && commitChip()}
            type="text"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            aria-label="Email address"
            aria-invalid={invalid || undefined}
            placeholder={ready ? "" : "Add an email"}
            className={cn(
              "h-[34px] min-w-0 flex-1 bg-transparent text-[14px] leading-5 tracking-[-0.08px] text-dl-ink-primary outline-none placeholder:text-dl-ink-faint",
              ready && !draft ? "basis-0" : "basis-24 px-2",
              invalid && "text-dl-danger",
            )}
          />
        </div>
        {ready && (
          <RoleTrigger
            label={ROLE_LABEL[inviteRole]}
            name="Invite as"
            open={menu?.id === "invite"}
            onOpen={(button, trusted, keyboard) => openMenu("invite", button, trusted, keyboard)}
          />
        )}
        <button
          type="button"
          disabled={!ready}
          onClick={invite}
          className="dl-focus-ring h-[34px] shrink-0 rounded-[9px] bg-dl-inverse px-3.5 text-[14px] leading-5 font-medium tracking-[-0.08px] text-dl-ink-inverse transition-[background-color,color,transform] motion-reduce:transition-none duration-dl-press ease-dl-press motion-safe:active:scale-[.97] disabled:bg-dl-canvas disabled:text-dl-ink-faint dark:disabled:bg-dl-hover"
        >
          Invite
        </button>
      </div>

      <ul aria-label="People with access" className="m-0 mt-3 flex list-none flex-col p-0">
        <AnimatePresence initial={false}>
          {members.map(member => (
            <motion.li
              key={member.id}
              className="grid"
              initial={{ gridTemplateRows: "0fr", opacity: 0 }}
              animate={{ gridTemplateRows: "1fr", opacity: 1, transition: { gridTemplateRows: travel, opacity: { duration: T_ENTER, ease: EASE_ENTER } } }}
              exit={{ gridTemplateRows: "0fr", opacity: 0, transition: { gridTemplateRows: travel, opacity: { duration: T_EXIT, ease: EASE_EXIT } } }}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="flex h-[46px] items-center gap-[11px]">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-[30px] shrink-0 place-items-center rounded-full text-[12px] leading-4 font-medium transition-colors duration-dl-enter ease-dl-enter",
                      fresh.includes(member.id) ? "bg-dl-inverse text-dl-ink-inverse" : "bg-dl-subtle text-dl-ink-muted",
                    )}
                  >
                    {initials(member.name)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px] leading-5 tracking-[-0.08px] text-dl-ink-primary">{member.name}</span>
                  {member.role === "owner" ? (
                    <span className="shrink-0 text-[13px] leading-[18px] text-dl-ink-muted">Owner</span>
                  ) : (
                    <span className="flex shrink-0 items-center">
                      <span aria-hidden="true" data-role-check-slot="" className="grid size-3.5 place-items-center text-dl-ink-muted">
                        <AnimatePresence>
                          {changed === member.id && (
                            <motion.svg
                              key="check"
                              data-role-check=""
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.4"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              className="size-3.5"
                              initial={{ opacity: 1 }}
                              exit={{ opacity: 0, transition: { duration: T_EXIT, ease: EASE_EXIT } }}
                            >
                              <motion.path
                                d="M20 6 9 17l-5-5"
                                initial={reduced ? false : { pathLength: 0 }}
                                animate={{ pathLength: 1 }}
                                transition={{ duration: reduced ? 0 : T_TRAVEL, ease: EASE_TRAVEL }}
                              />
                            </motion.svg>
                          )}
                        </AnimatePresence>
                      </span>
                      <RoleTrigger
                        label={ROLE_LABEL[member.role]}
                        name={member.name}
                        open={menu?.id === member.id}
                        onOpen={(button, trusted, keyboard) => openMenu(member.id, button, trusted, keyboard)}
                      />
                    </span>
                  )}
                </div>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>

      <AnimatePresence>
        {menu && (
          <RoleMenu
            key={menu.id}
            menu={menu}
            value={menuValue}
            removable={menu.id !== "invite"}
            onPick={pick}
            onClose={closeMenu}
            reduced={reduced}
          />
        )}
      </AnimatePresence>

      <span role="status" aria-live="polite" className="sr-only">{note}</span>
    </div>
  );
}
