import { SigningDocumentItem, SigningDocumentSigner, SigningType } from '@api/models/los/signing-document';
import { DocumentCardItem, DocumentCardSigner } from '@app/typings/document';

/** Signer roles from `credit-applications/signing-documents` the front has texts for. */
const KNOWN_SIGNER_ROLES = new Set(['FOUNDER', 'DIRECTOR', 'INDIVIDUAL_ENTREPRENEUR', 'GUARANTOR']);

export function isMyIdSigning(document: SigningDocumentItem | null | undefined): boolean {
  return !!document?.signingTypes?.includes(SigningType.MyId);
}

/** The current user's signer row of the document, if they are a signer. */
export function findOwnSigner(
  document: SigningDocumentItem | null | undefined,
  pinfl: string | null | undefined,
): SigningDocumentSigner | null {
  if (!document || !pinfl) {
    return null;
  }

  return document.signers?.find((signer) => signer.pinfl === pinfl) ?? null;
}

export function toDocumentCard(document: SigningDocumentItem, userPinfl?: string | null): DocumentCardItem {
  const ownSigner = findOwnSigner(document, userPinfl);

  return {
    id: document.documentId,
    type: document.documentType,
    title: document.documentName,
    isSigned: document.signingStatus === 'SIGNED',
    createdDate: null,
    signedDate: null,
    signingStatus: document.signingStatus ?? 'NOT_SIGNED',
    signers: (document.signers ?? []).map((signer) => toCardSigner(signer, userPinfl)),
    canSign: isMyIdSigning(document) && !!ownSigner && ownSigner.status !== 'SIGNED',
  };
}

function toCardSigner(signer: SigningDocumentSigner, userPinfl?: string | null): DocumentCardSigner {
  const role = signer.role ?? '';

  return {
    role,
    roleKey: KNOWN_SIGNER_ROLES.has(role) ? `documents.signers.role.${role.toLowerCase()}` : null,
    status: signer.status ?? 'NOT_SIGNED',
    isMe: !!userPinfl && signer.pinfl === userPinfl,
  };
}
