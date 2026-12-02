# Security Policy

## Project status

Cohort is an **early-stage project** and has **not been audited**. No independent
security review, penetration test or cryptographic review has been performed. The
codebase may contain bugs, incomplete mitigations or security defects.

It is provided **as is**, without warranty of any kind, express or implied. You are
responsible for evaluating whether it is appropriate for your threat model and for
complying with applicable law.

## Supported versions

There are no long-term support branches yet. Security fixes, when available, are
applied to the `master` branch.

## Reporting a vulnerability

Please **do not open a public issue** for security-sensitive reports.

1. Use GitHub's private vulnerability reporting for this repository
   ("Security" → "Report a vulnerability"), or open a minimal public issue asking for
   a private channel without disclosing details.
2. Include: affected version or commit, reproduction steps, expected versus observed
   behavior, and the impact you believe is possible.
3. Allow reasonable time for triage and remediation before public disclosure.

There is no bug bounty program.

## Threat model and known limitations

Cohort is designed for small trusted groups and a self-hosted, honest-but-curious
server. It does **not** protect against compromised endpoints, malicious browser
extensions, or an operator who can serve modified client code.

Known gaps at this stage:

- No independent audit or formal verification of the cryptographic design.
- No rate limiting, abuse controls or audit logging.
- No key transparency or remote attestation.
- Account metadata, room membership, timestamps and traffic patterns are visible to
  the server.
- The user interface is currently Spanish-only.

Do not use Cohort for regulated data, confidential production workloads or any
scenario where a defect could cause significant harm.
