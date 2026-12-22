import type { Collection } from "@brain/shared";

import { collectionTextClass } from "../../lib/collections.ts";
import { VaultIcon } from "../cockpit/vault-icon.tsx";

/** A collection's own icon in its own colour, beside its name. */
export function CollectionIdentity({ collection }: { collection: Collection }) {
  return (
    <VaultIcon
      name={collection.icon}
      className={`size-6 shrink-0 ${collectionTextClass[collection.color]}`}
    />
  );
}
