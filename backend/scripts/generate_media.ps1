Add-Type -AssemblyName System.Speech

$listeningDir = "d:\Antigravity\Assesment_App\frontend\public\audio\listening"
$videoDir = "d:\Antigravity\Assesment_App\frontend\public\video"
New-Item -ItemType Directory -Force -Path $listeningDir | Out-Null
New-Item -ItemType Directory -Force -Path $videoDir | Out-Null

function Save-Speech($path, $voice, $rate, $text) {
    $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $synth.SelectVoice($voice)
    $synth.Rate = $rate
    $synth.SetOutputToWaveFile($path)
    $synth.Speak($text)
    $synth.Dispose()
}

function Save-Dialogue($path, $turns) {
    $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $pb = New-Object System.Speech.Synthesis.PromptBuilder
    foreach ($turn in $turns) {
        $pb.StartVoice($turn.voice)
        $pb.AppendText($turn.text)
        $pb.EndVoice()
        $pb.AppendBreak([TimeSpan]::FromMilliseconds(450))
    }
    $synth.Rate = 0
    $synth.SetOutputToWaveFile($path)
    $synth.Speak($pb)
    $synth.Dispose()
}

# LIST-01
Save-Speech "$listeningDir\LIST-01.wav" "Microsoft Zira Desktop" 0 "Thank you for calling Horizon Home Goods support. I checked your order number 4829, and I see that the coffee maker you ordered on Tuesday was held up at our regional sorting center due to severe weather. Rather than waiting another four days for that shipment to clear, I can send out a replacement unit today using express shipping at no extra charge. You will receive a new tracking link by email within thirty minutes, and if the original package eventually arrives, you can simply refuse delivery or drop it off with the prepaid return label we will include."

# LIST-02 (Two speakers)
Save-Dialogue "$listeningDir\LIST-02.wav" @(
    @{ voice = "Microsoft Zira Desktop"; text = "Hi Jordan, do you have a minute before the client call? I wanted to flag one change in the quarterly report." },
    @{ voice = "Microsoft David Desktop"; text = "Sure, Maya. What changed?" },
    @{ voice = "Microsoft Zira Desktop"; text = "Marketing updated the survey numbers late yesterday, so the retention chart on slide six is slightly off. I already uploaded the corrected spreadsheet to the shared folder, but I haven't had time to paste the new chart into the deck." },
    @{ voice = "Microsoft David Desktop"; text = "Got it. I'll swap in the updated chart right now and double-check the summary figures before we present at two o'clock." }
)

# LIST-03
Save-Speech "$listeningDir\LIST-03.wav" "Microsoft David Desktop" 0 "Attention passengers waiting for the 4:15 express train to Oakridge. Due to routine track maintenance on Platform 3, this afternoon's departure has been moved to Platform 7, located across the main concourse. Boarding will begin in ten minutes. Passengers with heavy luggage or mobility needs may use the central elevator near the ticket booth. Please have your digital or printed tickets ready before reaching the platform gates."

# LIST-04 (Two speakers)
Save-Dialogue "$listeningDir\LIST-04.wav" @(
    @{ voice = "Microsoft David Desktop"; text = "Are we still hiking Pine Ridge Trail on Saturday morning?" },
    @{ voice = "Microsoft Zira Desktop"; text = "I checked the forecast, and heavy rain is expected until noon, so the upper trail might be muddy and slippery. How about we push our start time to one o'clock, or switch to the paved lakeside loop instead?" },
    @{ voice = "Microsoft David Desktop"; text = "Let's do the lakeside loop in the afternoon. Even if it's still cloudy, the path stays dry, and we can grab coffee at the visitor center afterward." }
)

# LIST-05
Save-Speech "$listeningDir\LIST-05.wav" "Microsoft Zira Desktop" 0 "Working from a kitchen table or a soft couch may feel convenient for an hour, but over weeks it often leads to neck and lower-back strain. To set up a healthier workspace without buying expensive furniture, focus on three simple adjustments. First, raise your laptop on a stack of sturdy books so the top of the screen aligns with your eye level. Second, use an external keyboard and mouse so your elbows stay relaxed near your sides at a ninety-degree angle. Finally, place a small cushion behind your lower back if your chair lacks built-in support."

# Instructions 30-second narration
$instrWav = "$videoDir\instructions_temp.wav"
Save-Speech $instrWav "Microsoft Zira Desktop" 0 "Welcome to your English Assessment Simulation. Please remain in a quiet room and keep your browser in full-screen mode throughout the session. During the speaking and pronunciation sections, recording starts automatically when each question appears and stops when the timer reaches zero. Questions cannot be paused, replayed, or retaken. After speaking, you will complete listening and reading comprehension modules. Speak clearly, stay on topic, and do your best. You may begin whenever you are ready."

# Render a clean 30-second 1280x720 MP4 video with ffmpeg combining a clean slate background + title + narration
ffmpeg -y -f lavfi -i "color=c=#0F172A:s=1280x720:d=30" -i $instrWav -vf "drawtext=text='English Assessment Simulator':fontcolor=white:fontsize=46:x=(w-text_w)/2:y=(h-text_h)/2-60,drawtext=text='Automatic recording • No replay or retake • Keep full-screen active':fontcolor=#94A3B8:fontsize=24:x=(w-text_w)/2:y=(h-text_h)/2+20" -c:v libx264 -tune stillimage -pix_fmt yuv420p -c:a aac -b:a 128k -shortest "$videoDir\instructions.mp4" 2>$null

if (Test-Path $instrWav) { Remove-Item $instrWav -Force }
Write-Output "Media generation complete."
Get-ChildItem $listeningDir | Select-Object Name, Length
Get-ChildItem $videoDir | Select-Object Name, Length
