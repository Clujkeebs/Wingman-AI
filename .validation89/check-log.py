import sys,re,pathlib
log=pathlib.Path(sys.argv[1]).read_text(errors="replace")
required="""testLocalSecondMessageQueuesWithoutCancellingFirst
testRestoredLocalDraftIsNotAReceiptOrAQueuedAction
testStaleServerDoesNotRetryOnLegacyEndpoint
testCameraKeepsOriginalRefUntilOneResult
testReleasedQuickGeneratesOnTheSimulator
testChoiceFromPreviousAccountCannotSubmitOrCloseCurrentQuestion
testFinalRetractionPrecedesCaptureAndDelivery
testReceiptRequiresBothIdentitiesAndCurrentHistory
testPlannerResumesInOriginalScopeOnly
testCompactApprovalMenuClearsFacesAndSurvivesTranscriptScroll
testPendingQuestionKeepsReturnOutOfChat
testFocusedReturnAndSubmitYieldOneRecoverableCameraTurn
testLostAdviceReceiptKeepsExactPhotosAndDoesNotRepeat""".split()
def passed(name):
 return any(re.search(r"Test Case .*\b"+name+r"\b.* passed\b",l) for l in log.splitlines())
for name in required:
 if not passed(name): sys.exit("Missing native pass: "+name)
if not re.search(r"(?m)^\*\* TEST (?:EXECUTE )?SUCCEEDED \*\*\s*$",log) or re.search(r"Test Case .* failed\b|TEST (?:EXECUTE )?FAILED",log):
 sys.exit("XCTest completion missing or a case failed")
print("Required native cases passed:",len(required))
for line in [l for l in log.splitlines() if "Executed " in l and " failure" in l][-1:]:
 print(line.strip()[:150])
if re.search(r"Test Case .* skipped\b|Test skipped|\b[1-9][0-9]* tests? skipped|\b[1-9][0-9]* skipped",log):sys.exit("Review skipped tests before accepting this run")
