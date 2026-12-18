import {
  formatTeamLabel,
  isDelegationOpen,
  isSelfAssignedDelegation,
  type DelegationItem,
  type DelegationPersonRef,
  type DelegationResultLink,
} from "@brain/shared";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  ExternalLink,
  FileText,
  Info,
  Link2,
} from "lucide-react";

import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import {
  DELEGATION_STATUS_META,
  formatDelegationDue,
  parseInlineDelegationText,
} from "./delegation-meta.ts";

export function PersonRefBadge({
  person,
  onNavigate,
}: {
  person: DelegationPersonRef;
  onNavigate?: () => void;
}) {
  if (person.kind === "self") {
    return <span data-delegation-self-badge>Tu (self)</span>;
  }

  if (person.resolved && person.path) {
    return (
      <Link
        data-delegation-person-link
        to="/items/$"
        params={{ _splat: person.path }}
        onClick={onNavigate}
      >
        {person.label}
      </Link>
    );
  }

  return (
    <span
      data-delegation-unresolved
      title={`Scheda non trovata nel vault: ${person.target}`}
      aria-label={`${person.label} (scheda non trovata)`}
    >
      <AlertTriangle aria-hidden="true" className="size-3 shrink-0" />
      <span>{person.label}</span>
    </span>
  );
}

export function InlineDelegationText({
  text,
  links,
  onNavigate,
}: {
  text: string;
  links: DelegationItem["links"];
  onNavigate?: () => void;
}) {
  const segments = parseInlineDelegationText(text, links);

  return (
    <>
      {segments.map((segment, index) => {
        if (segment.kind === "text") {
          return <span key={index}>{segment.text}</span>;
        }

        if (segment.path) {
          return (
            <Link
              key={index}
              className="rounded-sm text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              to="/items/$"
              params={{ _splat: segment.path }}
              onClick={onNavigate}
            >
              {segment.label}
            </Link>
          );
        }

        return (
          <span
            key={index}
            className="text-warning underline decoration-dotted"
            title={`Scheda non trovata: ${segment.target}`}
          >
            {segment.label}
          </span>
        );
      })}
    </>
  );
}

export function ResultLinkView({
  resultLink,
  onNavigate,
}: {
  resultLink: DelegationResultLink;
  onNavigate?: () => void;
}) {
  if (resultLink.kind === "url") {
    return (
      <a
        href={resultLink.url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex max-w-full items-center gap-1.5 break-all text-sm text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
        <span>{resultLink.label}</span>
      </a>
    );
  }

  if (resultLink.kind === "item" && resultLink.resolved && resultLink.path) {
    return (
      <Link
        to="/items/$"
        params={{ _splat: resultLink.path }}
        onClick={onNavigate}
        className="inline-flex max-w-full items-center gap-1.5 break-words text-sm text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <Link2 aria-hidden="true" className="size-3.5 shrink-0" />
        <span>{resultLink.label}</span>
      </Link>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 break-words text-sm text-muted-foreground">
      <Link2 aria-hidden="true" className="size-3.5 shrink-0" />
      <span>{resultLink.label}</span>
    </span>
  );
}

/**
 * Shared read-only detail dialog opened identically from both the Incarichi view and Person cards.
 */
export function DelegationDetailDialog({
  delegation,
  today,
  open,
  onOpenChange,
  fromPersonView = false,
}: {
  delegation: DelegationItem | null;
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fromPersonView?: boolean;
}) {
  if (!delegation) return null;

  const statusMeta = DELEGATION_STATUS_META[delegation.status];
  const StatusIcon = statusMeta.icon;
  const due = formatDelegationDue(delegation, today);
  const openStatus = isDelegationOpen(delegation.status);
  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-delegation-detail>
        <DialogHeader>
          <div data-delegation-detail-badges>
            <span data-delegation-pill data-team={delegation.team}>
              {formatTeamLabel(delegation.team)}
            </span>
            <span data-delegation-pill data-status={delegation.status}>
              <StatusIcon aria-hidden="true" />
              {statusMeta.label}
            </span>
            {due && (
              <span data-delegation-pill data-urgency={due.urgency}>
                <Calendar aria-hidden="true" />
                {due.urgencyLabel ? `${due.urgencyLabel} · ${due.dateLabel}` : due.dateLabel}
              </span>
            )}
          </div>
          <DialogTitle>{delegation.title}</DialogTitle>
          <DialogDescription>
            <span className="font-mono text-xs">{delegation.id}</span>
            {" · "}
            <span>{statusMeta.description}</span>
          </DialogDescription>
        </DialogHeader>

        {delegation.status === "planned" && (
          <div data-delegation-detail-note role="note">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span>
              <strong>Pianificato</strong> indica che il referente è stato individuato, non che
              l’incarico sia già stato accettato o avviato.
            </span>
          </div>
        )}

        {due?.urgency === "overdue" && (
          <div data-delegation-detail-note data-tone="destructive" role="note">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
            <span>
              Scadenza superata ({due.iso}): lo stato resta <strong>{statusMeta.label}</strong> fino
              a conferma esplicita nel registro.
            </span>
          </div>
        )}

        <div data-delegation-detail-grid>
          <div data-delegation-detail-field>
            <span className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
              Guida (Referente)
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <PersonRefBadge person={delegation.lead} onNavigate={close} />
            </div>
          </div>

          <div data-delegation-detail-field>
            <span className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
              Contribuisce
            </span>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {delegation.contributors.length > 0 ? (
                delegation.contributors.map((person, index) => (
                  <span key={`${person.raw}-${index}`} className="inline-flex items-center">
                    <PersonRefBadge person={person} onNavigate={close} />
                    {index < delegation.contributors.length - 1 && (
                      <span className="text-muted-foreground">,</span>
                    )}
                  </span>
                ))
              ) : (
                <span className="text-muted-foreground">Nessun collaboratore</span>
              )}
            </div>
          </div>

          <div data-delegation-detail-field>
            <span className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
              Assegnato da
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              {delegation.assignedBy ? (
                <>
                  <PersonRefBadge person={delegation.assignedBy} onNavigate={close} />
                  {isSelfAssignedDelegation(delegation) && (
                    <span data-delegation-self-assigned>Preso in carico autonomamente</span>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">Non indicato</span>
              )}
            </div>
          </div>

          <div data-delegation-detail-field>
            <span className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
              Scadenza
            </span>
            <span className="text-sm">
              {due ? (
                <>
                  {due.dateLabel}{" "}
                  <span className="font-mono text-xs text-muted-foreground">({due.iso})</span>
                </>
              ) : (
                <span className="text-muted-foreground">Nessuna scadenza</span>
              )}
            </span>
          </div>

          <div data-delegation-detail-field>
            <span className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
              Team
            </span>
            <span className="text-sm">
              {formatTeamLabel(delegation.team)}{" "}
              <span className="font-mono text-xs text-muted-foreground">({delegation.team})</span>
            </span>
          </div>
        </div>

        <div data-delegation-detail-section>
          <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
            Prossimo passo
          </h3>
          {delegation.nextStep ? (
            <p className="break-words text-sm leading-relaxed text-foreground">
              <InlineDelegationText
                text={delegation.nextStep}
                links={delegation.links}
                onNavigate={close}
              />
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Nessun prossimo passo indicato.</p>
          )}
        </div>

        <div data-delegation-detail-section>
          <h3 className="text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
            Esito
          </h3>
          {delegation.result ? (
            <div className="space-y-1.5">
              <p className="break-words text-sm leading-relaxed text-foreground">
                <InlineDelegationText
                  text={delegation.result}
                  links={delegation.links}
                  onNavigate={close}
                />
              </p>
              {openStatus && (
                <p className="text-xs text-muted-foreground">
                  Esito parziale registrato: l’incarico rimane aperto finché lo stato non viene
                  aggiornato nel registro.
                </p>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Nessun esito registrato.</p>
          )}

          {delegation.resultLink && (
            <div className="pt-1">
              <ResultLinkView resultLink={delegation.resultLink} onNavigate={close} />
            </div>
          )}
        </div>

        <DialogFooter>
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link
                to="/items/$"
                params={{ _splat: delegation.sourcePath }}
                onClick={close}
                title={`${delegation.sourcePath}:${delegation.line}`}
              >
                <FileText aria-hidden="true" />
                Apri file registro
              </Link>
            </Button>

            <div className="flex items-center gap-2">
              {fromPersonView && (
                <Button asChild variant="outline" size="sm">
                  <Link
                    to="/delegations"
                    search={{ team: delegation.team, id: delegation.id }}
                    onClick={close}
                  >
                    Vedi in Incarichi
                    <ArrowUpRight aria-hidden="true" />
                  </Link>
                </Button>
              )}
              <Button type="button" variant="secondary" size="sm" onClick={close}>
                Chiudi
              </Button>
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
