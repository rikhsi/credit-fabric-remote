import { DocumentSigningStatus, SignerSigningStatus } from '@api/models/los/signing-document';

/** Signer row of a signing document card. */
export interface DocumentCardSigner {
  role: string;
  /** Translation key of the role, `null` for a role the front doesn't know (shown as is). */
  roleKey: string | null;
  status: SignerSigningStatus;
  /** This signer is the current user (`getUserInfo().pinfl`). */
  isMe: boolean;
}

/**
 * View-model for `cf-docs-application` cards.
 * `DocumentItem` (application docs) is structurally compatible; signing documents are mapped via `toDocumentCard`.
 */
export interface DocumentCardItem {
  id: number | string;
  type: string;
  isSigned: boolean;
  /** Explicit display name; falls back to the translated `type` when absent. */
  title?: string;
  createdDate?: string | null;
  signedDate?: string | null;
  /** Signing documents only. */
  signingStatus?: DocumentSigningStatus;
  signers?: DocumentCardSigner[];
  /** `signingTypes` has MY_ID and the current user still has to sign — the card shows «Подписать». */
  canSign?: boolean;
}
