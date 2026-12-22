import type { Collection } from "@brain/shared";

import { collectionIcon, collectionTextClass } from "../../lib/collections.ts";
import { cn } from "../../lib/utils.ts";
import { VaultIcon } from "../cockpit/vault-icon.tsx";

/** A collection's own icon in its own colour, beside its name. */
export function CollectionIdentity({
  collection,
  className = "size-6",
}: {
  collection: Collection;
  className?: string;
}) {
  return (
    <VaultIcon
      name={collectionIcon(collection)}
      className={cn("shrink-0", collectionTextClass[collection.color], className)}
    />
  );
}
