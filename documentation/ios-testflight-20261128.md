# iOS TestFlight Candidate - November 28, 2026

## Identity And Authorization

- App Store listing: Dinner Swipe Nutrition.
- App Store Connect app ID: `6840451715`.
- Apple team: DATA CENTRIC SOFTWARE SOLUTIONS LLC, `PRW8Y9X84C`.
- Existing bundle identifier: `dev.dcss.dinnerswipe`.
- Candidate: version/runtime `0.3.1`, iOS build `32`.
- EAS project: `fbe8bf7c-1e7e-4ace-9cd8-68f231173d90`; production/store profile.
- Owner authorized configuration, verification, an iOS build and upload of the
  verified artifact to TestFlight only. No public release, paid-billing enablement,
  live web/API deployment, GitHub push, credential rotation or Android build.

The owner completed managed signing and upload-key setup. The upload target is
now explicit in `apps/mobile/eas.json`. The existing native-input guard includes
that file, so the runtime and reviewed release numbers were incremented rather
than weakening the guard or reusing the previous sealed runtime. Android code32
is reserved in source for a later authorized build; no Android artifact is implied.
The SDK and native dependencies are unchanged. Existing installed apps and update
channels are unchanged; this task publishes no EAS Update.

## Included App Changes

- Previously verified concise account-deletion and subscription copy, retaining
  ownership-transfer, password, purchase and billing-acknowledgement safeguards.
- Post-save recipe finishing suggestions consistent with Needs Work, with Keep
  editing and Complete anyway. Continued edits update the saved recipe rather
  than creating duplicates. Completion requires backend confirmation and cannot
  approve a rejected recipe.
- A successful save resets required-field interaction state without displaying
  a false missing-name error.

## Local Verification

- TypeScript passed; ESLint passed with zero errors and 73 existing warnings.
- 774 mobile tests in 72 suites passed with a cold transform cache.
- 7 icon tests, 16 runtime/store tests and 15 infrastructure contract tests passed.
- 20 focused backend recipe feedback/edit tests passed in isolated SQLite with
  provider dispatch disabled. Production data was not used for test writes.
- iOS Hermes and web exports passed.
- Mocked browser flows passed at 320x568, 390x844 and 1440x900, including retry
  without duplicate creation, subsequent edits and completed-review history.
  Mobile screenshots were inspected; no production API requests were permitted.
- EAS production public-environment contract and source runtime seal passed.
- Upload archive inspected: no real environment files, backup/media contents,
  credential files, embedded private keys or credential-bearing Git URLs.

Private evidence and the checksummed pre-change source backup are under
`/tmp/dinner-ios-testflight-20261128`. This is local verification, not a claim that
GitHub CI, Xcode compilation, Apple processing or physical-device tests passed.

## Native Release Gates

At candidate preparation, signed compilation and upload are still pending.
Use existing EAS signing with `--freeze-credentials`, never automatic credential
creation or `--auto-submit`. Record the exact build ID and source commit, inspect
the IPA identity, provisioning, entitlements, runtime, permissions and bundled
secrets, then submit that exact verified ID. Do not select `--latest`.

Apple processing, any outstanding export-compliance declaration and actual
TestFlight installation are separate gates. Paid native subscriptions remain
disabled pending product configuration, protected verification credentials,
reviewed sandbox/production separation and real purchase/restoration acceptance.
The 30-day complimentary Premium grant is not an auto-converting store trial.

## Isolation And Recovery

No production services, database schema, media or existing signed releases are
changed by this candidate. Keep the source backup and build evidence private;
do not revoke signing credentials or restore production data as build recovery.
If a native build fails, retain its logs and stop before submission. A TestFlight
upload is not public App Store release authorization.

## Signed Build And Upload Result

The candidate was built from local source commit
`2dcaed088b48b0e53a6110864ffe40d8fbe6f67a`. No GitHub push was requested or made.

- EAS iOS build: `564ddf83-f729-4f94-be26-775c82eb1158`, `FINISHED`.
- Signed build completed November 28, 2026 at 22:32:38 UTC.
- IPA: 26,828,746 bytes, SHA-256
  `18bd797c7054b76fc698e62c26e1a9404a28dba13bc760434526a3db6b2f44b3`.
- EAS submission: `559d2131-f740-4192-b703-5f3aa98dd07c`, `FINISHED`.
- Upload to App Store Connect app `6840451715` completed at 22:37:19 UTC.
- Apple processing remains separate. At the 22:38 UTC read-only check, Apple's
  API had not listed the new TestFlight build yet. An accepted upload is not
  proof of TestFlight availability or public App Review approval.
- At the final 22:40 UTC API readback, Apple listed version0.3.1/build32 with
  processingState `VALID`, but internal/external state
  `MISSING_EXPORT_COMPLIANCE`. The owner must complete that declaration before
  distributing the build to testers. No declaration was submitted by this task.

Before upload, the IPA passed bundle/version/build/team checks, Apple-root-trusted
provisioning and CMS verification, signer authorization against the signed profile,
all 517 main-executable code-page hashes, Info.plist/resource/embedded entitlement
seals and 216 resource hashes. Apple's critical distribution-certificate marker
was explicitly checked before OpenSSL chain/signature validation. The supplementary
cross-platform Mach-O verifier was not treated as Apple's authoritative validator.
Sixteen bundled privacy manifests parsed; microphone, camera, photos and Face ID
purpose strings were present; minimum iOS is 16.4. Production update project,
channel, runtime and embedded fallback were verified. No private key or real
environment file was bundled. Final iPhone/device behavior is still untested.

The first scheduling attempt included automated tester notes, which Expo rejected
as Enterprise-only before creating a submission. The normal upload was retried
without that optional feature, using the same verified build. No plan upgrade,
extra build, automatic testing group or public release was created.

Private retained IPA, source backup and verification receipts:
`backups/ios-testflight-20261128` (directory mode 0700). This is not a public
download location. Existing Android download archives are untouched.

Next owner steps: open TestFlight, resolve the export-compliance prompt
truthfully, add build32 to the existing Initial Test
group and invite the owner. Test the App Store-delivered build on an iPhone.
Paid Apple and Google providers remain disabled. Agreements, subscription product
configuration, server verification, purchase/restoration tests and final store
privacy declarations remain public-launch gates.
