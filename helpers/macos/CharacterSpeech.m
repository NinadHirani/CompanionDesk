// Local speech only. Read a single plain-text request over stdin. stdout emits
// fixed animation events, never the utterance, phonetic spelling or audio.
#import <AppKit/AppKit.h>
#import <unistd.h>

static void emit(NSString *value) {
    puts(value.UTF8String);
    fflush(stdout);
}

static NSString *mouth(NSString *phoneme) {
    NSString *s = phoneme.uppercaseString;
    if ([@[@"P",@"B",@"M",@"_",@"SIL",@"PAU",@"%"] containsObject:s]) return @"closed";
    if ([@[@"F",@"V"] containsObject:s]) return @"teeth";
    if ([@[@"OW",@"UW",@"UH",@"OY",@"AO",@"W",@"R",@"O",@"U"] containsObject:s]) return @"round";
    if ([@[@"AA",@"AH",@"AW",@"AE",@"AY",@"AX",@"A"] containsObject:s]) return @"open";
    if ([@[@"IH",@"IY",@"EH",@"EY",@"I",@"E",@"Y",@"S",@"Z"] containsObject:s]) return @"wide";
    return @"narrow";
}

// Classic voices supply arrays of per-phoneme dictionaries. Do not assume
// numeric opcodes are portable between the available voices.
static void collect(id object, NSMutableDictionary *table) {
    if ([object isKindOfClass:NSArray.class]) {
        for (id item in object) collect(item, table);
    } else if ([object isKindOfClass:NSDictionary.class]) {
        NSNumber *code = nil;
        NSString *symbol = nil;
        for (id key in object) {
            id value = object[key];
            NSString *name = [[key description] lowercaseString];
            if (([name containsString:@"opcode"] || [name hasSuffix:@"code"]) && [value respondsToSelector:@selector(intValue)]) code = @([value intValue]);
            if ([name containsString:@"symbol"] && [value isKindOfClass:NSString.class]) symbol = value;
            if ([value isKindOfClass:NSArray.class] || [value isKindOfClass:NSDictionary.class]) collect(value,table);
        }
        if (code && symbol.length) table[code] = mouth(symbol);
    }
}

@interface Listener : NSObject <NSSpeechSynthesizerDelegate>
@property(nonatomic,strong) NSMutableDictionary *shapes;
@property(nonatomic) BOOL finished;
@property(nonatomic) BOOL success;
@end
@implementation Listener
- (void)speechSynthesizer:(NSSpeechSynthesizer *)sender willSpeakPhoneme:(short)opcode {
    emit(self.shapes[@(opcode)] ?: @"narrow");
}
- (void)speechSynthesizer:(NSSpeechSynthesizer *)sender willSpeakWord:(NSRange)range ofString:(NSString *)string {
    emit([NSString stringWithFormat:@"word %lu",(unsigned long)MIN(range.length,32)]);
}
- (void)speechSynthesizer:(NSSpeechSynthesizer *)sender didFinishSpeaking:(BOOL)finished {
    self.success = finished;
    self.finished = YES;
}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        BOOL probe = argc==2 && strcmp(argv[1],"--probe")==0;
        if (!probe && argc!=1) return 2;
        NSString *text = @"Please bring five blue maps home.";
        BOOL kai = NO;
        if (!probe) {
            NSData *input = [NSFileHandle.fileHandleWithStandardInput readDataToEndOfFile];
            if (!input.length || input.length>32000) return 2;
            NSDictionary *request = [NSJSONSerialization JSONObjectWithData:input options:0 error:NULL];
            if (![request isKindOfClass:NSDictionary.class]) return 2;
            text = request[@"text"];
            if (![text isKindOfClass:NSString.class] || text.length>4000 || !text.length) return 2;
            // Disable embedded speech commands, including sound-file commands.
            text = [[text stringByReplacingOccurrencesOfString:@"[" withString:@"("]
                         stringByReplacingOccurrencesOfString:@"]" withString:@")"];
            kai = [request[@"pack"] isEqual:@"kai"];
        }
        NSArray *voices = NSSpeechSynthesizer.availableVoices;
        NSArray *preferred = kai ? @[@"Daniel",@"Alex",@"Fred"] : @[@"Samantha",@"Karen",@"Victoria"];
        NSMutableArray *candidates = [NSMutableArray array];
        for (NSString *voice in voices) {
            NSDictionary *info = [NSSpeechSynthesizer attributesForVoice:voice];
            NSString *locale = [info[NSVoiceLocaleIdentifier] lowercaseString];
            if (![locale hasPrefix:@"en"] && ![[info[NSVoiceLanguage] lowercaseString] hasPrefix:@"en"]) continue;
            if ([preferred containsObject:info[NSVoiceName]]) [candidates insertObject:voice atIndex:0];
            else [candidates addObject:voice];
        }
        if (probe) fprintf(stderr,"Installed voices %lu, English %lu\n",(unsigned long)voices.count,(unsigned long)candidates.count);
        Listener *listener = [Listener new];
        NSSpeechSynthesizer *synth = nil;
        for (NSString *voice in candidates) {
            NSSpeechSynthesizer *candidate = [[NSSpeechSynthesizer alloc] initWithVoice:voice];
            if (!candidate) continue;
            NSMutableDictionary *table = [NSMutableDictionary dictionary];
            id data = [candidate objectForProperty:NSSpeechPhonemeSymbolsProperty error:NULL];
            if (probe && data) {
                NSLog(@"Phoneme keys %@",[data isKindOfClass:NSDictionary.class] ? [data allKeys] : [data class]);
                if ([data isKindOfClass:NSArray.class] && [[data firstObject] isKindOfClass:NSDictionary.class])
                    NSLog(@"Phoneme field keys %@",[[data firstObject] allKeys]);
            }
            collect(data,table);
            if (table.count>=8) { synth=candidate;listener.shapes=table;break; }
        }
        if (!synth) { emit(@"unavailable");return 3; }
        synth.delegate = listener;
        synth.rate = kai ? 165 : 182;
        NSURL *file = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString]];
        BOOL started = probe ? [synth startSpeakingString:text toURL:file] : [synth startSpeakingString:text];
        if (!started) {emit(@"unavailable");return 3;}
        emit(@"start");
        pid_t parent = getppid();
        while (!listener.finished && parent==getppid()) {
            [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.025]];
        }
        if (probe) [NSFileManager.defaultManager removeItemAtURL:file error:NULL];
        if (!listener.success) { [synth stopSpeaking];return 4; }
        emit(@"done");
        return 0;
    }
}
