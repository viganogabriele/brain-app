import {
  githubRepository,
  type Collection,
  type GraphNode,
  type IssuePriority,
  type IssueStatus,
  type IssueType,
  type ItemDetail,
  type Meta,
  type ProjectIssue,
} from "@brain/shared";
import {
  Blocks,
  Bug,
  CheckCircle2,
  Circle,
  CircleDot,
  Compass,
  Lightbulb,
  Sparkles,
  Timer,
  type LucideIcon,
} from "lucide-react";

export const ISSUE_TYPE_META: Record<IssueType, { label: string; icon: LucideIcon }> = {
  idea: { label: "Idea", icon: Lightbulb },
  proposal: { label: "Proposal", icon: Compass },
  improvement: { label: "Improvement", icon: Sparkles },
  feature: { label: "Feature", icon: Blocks },
  bug: { label: "Bug", icon: Bug },
};

export const ISSUE_PRIORITY_META: Record<IssuePriority, { label: string; rank: number }> = {
  urgent: { label: "Urgent", rank: 0 },
  high: { label: "High", rank: 1 },
  normal: { label: "Normal", rank: 2 },
  low: { label: "Low", rank: 3 },
};

export const ISSUE_STATUS_META: Record<
  IssueStatus,
  { label: string; shortLabel: string; description: string; icon: LucideIcon; rank: number }
> = {
  evaluating: {
    label: "To evaluate",
    shortLabel: "Evaluate",
    description: "Idea or proposal still under evaluation",
    icon: Lightbulb,
    rank: 2,
  },
  todo: {
    label: "To do",
    shortLabel: "To do",
    description: "Confirmed work ready to be done",
    icon: Circle,
    rank: 1,
  },
  "in-progress": {
    label: "In progress",
    shortLabel: "In progress",
    description: "Currently being worked on",
    icon: Timer,
    rank: 0,
  },
  done: {
    label: "Done",
    shortLabel: "Done",
    description: "Completed",
    icon: CheckCircle2,
    rank: 3,
  },
};

const REPO_FIELD = /^(?:github|github_url|repository|repo|repository_url|source_code)$/i;
const PROJECT_COLLECTION_NAME = /^(?:projects?|progetti|progetto)$/i;

export function isProjectCollection(collection?: Collection): boolean {
  if (!collection) return false;

  if (collection.issues === true) return true;

  if (collection.issues === false) return false;

  if (collection.fields.some((field) => REPO_FIELD.test(field.name))) return true;

  const folderTail = collection.folder.split("/").at(-1) ?? "";

  return PROJECT_COLLECTION_NAME.test(collection.name) || PROJECT_COLLECTION_NAME.test(folderTail);
}

export function supportsProjectIssues(
  item: ItemDetail,
  collection: Collection | undefined,
  issueCount: number,
): boolean {
  if (issueCount > 0) return true;

  if (collection?.issues === true) return true;

  if (collection?.issues === false) return false;

  return githubRepository(item) !== null || isProjectCollection(collection);
}

export function sortIssues(issues: ProjectIssue[]): ProjectIssue[] {
  return issues.toSorted(
    (left, right) =>
      Number(left.archived) - Number(right.archived) ||
      ISSUE_STATUS_META[left.status].rank - ISSUE_STATUS_META[right.status].rank ||
      ISSUE_PRIORITY_META[left.priority].rank - ISSUE_PRIORITY_META[right.priority].rank ||
      right.createdAt.localeCompare(left.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

export interface ProjectOption {
  value: string;
  label: string;
  group?: string;
}

export function buildProjectOptions(
  meta: Meta | undefined,
  nodes: GraphNode[] | undefined,
  issues: ProjectIssue[] | undefined,
): ProjectOption[] {
  const collections = meta?.collections ?? [];
  const collectionMap = new Map(collections.map((entry) => [entry.name, entry]));
  const seen = new Set<string>();
  const primary: ProjectOption[] = [];
  const secondary: ProjectOption[] = [];

  for (const node of nodes ?? []) {
    const collection = node.collection ? collectionMap.get(node.collection) : undefined;

    if (collection?.doneField) continue;
    const isProject = isProjectCollection(collection);

    const option: ProjectOption = {
      value: node.id,
      label: node.title,
      group: isProject ? (collection?.label ?? "Projects") : (collection?.label ?? "Notes"),
    };

    seen.add(node.id);

    if (isProject) primary.push(option);
    else secondary.push(option);
  }

  for (const issue of issues ?? []) {
    if (seen.has(issue.projectPath)) continue;
    seen.add(issue.projectPath);
    primary.push({
      value: issue.projectPath,
      label: issue.projectTitle,
      group: "With issues",
    });
  }

  const byLabel = (left: ProjectOption, right: ProjectOption) =>
    left.label.localeCompare(right.label);

  return [...primary.toSorted(byLabel), ...secondary.toSorted(byLabel)];
}

export function IssueHeaderIcon() {
  return CircleDot;
}
