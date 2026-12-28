# The chat search window. It tells the add-on what to do in JSON lines on standard
# output, and reads what was found from a file the add-on writes.
# It starts out of sight and shows when told to, so a click does not wait for it.
$script:wide = 600; $script:side = 100
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Drawing
Add-Type @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class Win {
  static Thread opening; static bool isOpened;
  // Windows hands a link to the app from here in half the time explorer.exe takes.
  public static void Open(string link) {
    isOpened = false;
    opening = new Thread(() => {
      try { using (Process.Start(new ProcessStartInfo(link) { UseShellExecute = true, ErrorDialog = false })) { } isOpened = true; } catch { }
    });
    opening.SetApartmentState(ApartmentState.STA);
    opening.IsBackground = true;
    opening.Start();
  }
  public static bool DidOpen() { return opening != null && opening.Join(900) && isOpened; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct Dot { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Dot p);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int what, out Rect r, int size);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool on);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int what);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int what, int value);
  [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr h);
}
'@
$script:under = [IntPtr]::Zero
$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), (New-Object System.Text.UTF8Encoding($false)))
$out.AutoFlush = $true
function Send-Line($data) { try { $out.WriteLine((ConvertTo-Json $data -Compress)) } catch { $win.Close() } }

[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
  Title="Find a chat" Width="640" Height="522" WindowStyle="None" AllowsTransparency="True" Background="Transparent"
  ShowInTaskbar="False" Topmost="True" ResizeMode="NoResize" WindowStartupLocation="Manual" Opacity="0" FontFamily="Consolas" UseLayoutRounding="True">
  <Border x:Name="Card" Margin="20" VerticalAlignment="Bottom" Background="#FAFAFA" BorderBrush="#E4E4E7" BorderThickness="1,1,1,0" CornerRadius="12,12,0,0">
    <StackPanel>
      <Grid Height="34">
        <Grid.ColumnDefinitions><ColumnDefinition Width="38"/><ColumnDefinition/><ColumnDefinition Width="16"/></Grid.ColumnDefinitions>
        <TextBlock x:Name="Glass" Text="&#xE721;" FontFamily="Segoe MDL2 Assets" FontSize="14" Foreground="#8F8F98" HorizontalAlignment="Center" VerticalAlignment="Center"/>
        <TextBlock x:Name="Hint" Grid.Column="1" Text="Describe a chat, like: projects i did yesterday" FontSize="14.4" Foreground="#A1A1AA" VerticalAlignment="Center" Margin="2,0,0,0" IsHitTestVisible="False"/>
        <TextBox x:Name="Field" Grid.Column="1" FontSize="14.4" Foreground="#09090B" Background="Transparent" BorderThickness="0" Padding="0" VerticalContentAlignment="Center" MaxLength="500" FocusVisualStyle="{x:Null}" AutomationProperties.Name="Describe a chat"/>
      </Grid>
      <Grid x:Name="Track" Height="1.5" Background="#E4E4E7" ClipToBounds="True" Visibility="Collapsed">
        <Border x:Name="Bar" Width="150" HorizontalAlignment="Left" Background="#09090B" Visibility="Hidden"><Border.RenderTransform><TranslateTransform/></Border.RenderTransform></Border>
      </Grid>
      <ScrollViewer x:Name="Fold" Height="0" VerticalScrollBarVisibility="Hidden" Focusable="False">
        <StackPanel x:Name="Found" Margin="6"/>
      </ScrollViewer>
    </StackPanel>
  </Border>
</Window>
'@
$win = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
$field = $win.FindName('Field'); $hint = $win.FindName('Hint'); $track = $win.FindName('Track')
$bar = $win.FindName('Bar'); $fold = $win.FindName('Fold'); $list = $win.FindName('Found')
$card = $win.FindName('Card'); $glass = $win.FindName('Glass')
$brush = New-Object System.Windows.Media.BrushConverter
$script:file = Join-Path ([IO.Path]::GetTempPath()) "chat-tabs-search-$PID.json"
$script:number = 0; $script:asked = ''; $script:seen = ''; $script:isClosing = $false; $script:wasFront = $false; $script:isCover = $false; $script:most = 430

# The tabs' own colors, as in bar.tsx.
function Set-Look($isDark) {
  $script:ink, $script:dim, $script:bad, $gray, $over, $line, $soft, $faint =
    if ($isDark) { '#F4F4F5', '#A1A1AA', '#F87171', '#1F1F1F', '#292929', '#3A3A3A', '#8F8F98', '#7C7C84' }
    else { '#09090B', '#71717A', '#DC2626', '#FAFAFA', '#F0F0F1', '#E4E4E7', '#8F8F98', '#A1A1AA' }
  $script:rest = [Windows.Media.ColorConverter]::ConvertFromString($gray)
  $script:lit = [Windows.Media.ColorConverter]::ConvertFromString($over)
  $card.Background = $brush.ConvertFromString($gray); $card.BorderBrush = $brush.ConvertFromString($line)
  $track.Background = $brush.ConvertFromString($line); $bar.Background = $brush.ConvertFromString($script:ink)
  $glass.Foreground = $brush.ConvertFromString($soft); $hint.Foreground = $brush.ConvertFromString($faint)
  # Windows draws a black cursor on a see-through field, whatever is behind it.
  $field.Foreground = $brush.ConvertFromString($script:ink); $field.CaretBrush = $field.Foreground
}
Set-Look $false

# Where the strip's right and bottom ends are, in dots. The app's window gives a place that is
# right with nothing open beside the chat and one line in the message box. The pointer, just
# clicked on the strip, gives one that is always right but moves with the hand: it is used
# only where the two are far apart.
function Get-Corner($told, $right, $bottom, $dots) {
  $dot = New-Object Win+Dot
  if ($null -ne $told.right -and $null -ne $told.down -and [Win]::GetCursorPos([ref]$dot)) {
    $x = $dot.X + [double]$told.right * $dots; $y = $dot.Y + [double]$told.down * $dots
    if ([Math]::Abs($x - $right) -gt 40 * $dots) { $right = $x }
    if ([Math]::Abs($y - $bottom) -gt 14 * $dots) { $bottom = $y }
  }
  $right; $bottom
}

function Get-Slide($to, $ms) {
  $move = New-Object System.Windows.Media.Animation.DoubleAnimation($to, [TimeSpan]::FromMilliseconds($ms))
  $move.EasingFunction = New-Object System.Windows.Media.Animation.CubicEase
  $move
}
function Set-Fold {
  $list.Measure((New-Object System.Windows.Size(($script:wide - 2), [double]::PositiveInfinity)))
  $high = if ($list.Children.Count) { [Math]::Min($script:most, $list.DesiredSize.Height) } else { 0 }
  $fold.BeginAnimation([Windows.FrameworkElement]::HeightProperty, (Get-Slide $high 150))
}
function Set-Busy($isBusy) {
  $slide = $bar.RenderTransform
  if ($isBusy) {
    $track.Visibility = 'Visible'; $bar.Visibility = 'Visible'
    $run = New-Object System.Windows.Media.Animation.DoubleAnimation(-150, $script:wide, [TimeSpan]::FromMilliseconds(1100))
    $run.RepeatBehavior = [System.Windows.Media.Animation.RepeatBehavior]::Forever
    $slide.BeginAnimation([Windows.Media.TranslateTransform]::XProperty, $run)
  } else { $bar.Visibility = 'Hidden'; $slide.BeginAnimation([Windows.Media.TranslateTransform]::XProperty, $null) }
}
function New-Line($text, $size, $color) {
  $line = New-Object System.Windows.Controls.TextBlock
  $line.Text = $text; $line.FontSize = $size; $line.Foreground = $brush.ConvertFromString($color); $line.TextTrimming = 'CharacterEllipsis'
  $line
}
function Show-Note($text, $color) {
  $list.Children.Clear()
  $line = New-Line $text 13 $color
  $line.Margin = '10,8'; $line.TextWrapping = 'Wrap'
  [void]$list.Children.Add($line)
  Set-Fold
}
function Show-Hits($hits, $trouble) {
  $list.Children.Clear()
  foreach ($hit in $hits) {
    $row = New-Object System.Windows.Controls.Border
    $row.CornerRadius = 8; $row.Padding = '10,7'; $row.Cursor = 'Hand'; $row.Tag = $hit
    $row.Background = New-Object System.Windows.Media.SolidColorBrush($script:rest)
    $words = New-Object System.Windows.Controls.StackPanel
    [void]$words.Children.Add((New-Line $hit.title 14.4 $script:ink))
    [void]$words.Children.Add((New-Line "$($hit.when) $([char]0xB7) $($hit.why)" 13 $script:dim))
    $row.Child = $words
    $row.Add_MouseEnter({ $this.Background.BeginAnimation([Windows.Media.SolidColorBrush]::ColorProperty, (New-Object System.Windows.Media.Animation.ColorAnimation($script:lit, [TimeSpan]::FromMilliseconds(150)))) })
    $row.Add_MouseLeave({ $this.Background.BeginAnimation([Windows.Media.SolidColorBrush]::ColorProperty, (New-Object System.Windows.Media.Animation.ColorAnimation($script:rest, [TimeSpan]::FromMilliseconds(150)))) })
    $row.Add_MouseLeftButtonUp({
      # Claude gets the keyboard back before the chat opens.
      [void][Win]::SetForegroundWindow($script:under)
      Send-Line @{ act = 'pick'; id = $this.Tag.id; title = $this.Tag.title }
      Close-Window
    })
    [void]$list.Children.Add($row)
  }
  if ($trouble) { $line = New-Line $trouble 13 $script:bad; $line.Margin = '10,8'; [void]$list.Children.Add($line) }
  Set-Fold
}
function Close-Window {
  if ($script:isClosing) { return }
  $script:isClosing = $true
  # The tabs come back under it as it fades.
  Send-Line @{ act = 'closing' }
  $fade = Get-Slide 0 150
  $fade.Add_Completed({ $win.Close() })
  $win.BeginAnimation([Windows.Window]::OpacityProperty, $fade)
}
function Start-Search {
  $text = $field.Text.Trim()
  if ($text -eq '' -or $text -eq $script:asked) { return }
  $script:asked = $text; $script:number++
  Set-Busy $true
  if (-not $list.Children.Count) { Show-Note 'Looking through your chats...' $script:dim }
  Send-Line @{ act = 'search'; number = $script:number; text = $text }
}

$pause = New-Object System.Windows.Threading.DispatcherTimer
$pause.Interval = [TimeSpan]::FromMilliseconds(600)
$pause.Add_Tick({ $pause.Stop(); if ($field.Text.Trim().Length -ge 3) { Start-Search } })
$field.Add_TextChanged({
  $hint.Visibility = if ($field.Text) { 'Hidden' } else { 'Visible' }
  $pause.Stop()
  if ($field.Text.Trim()) { $pause.Start(); return }
  $script:asked = ''; $script:number++
  Set-Busy $false
  $track.Visibility = 'Collapsed'
  $list.Children.Clear()
  Set-Fold
})
$win.Add_PreviewKeyDown({
  if ($_.Key -eq 'Escape') { $_.Handled = $true; [void][Win]::SetForegroundWindow($script:under); Close-Window }
  if ($_.Key -eq 'Return') { $_.Handled = $true; $pause.Stop(); Start-Search }
})

$look = New-Object System.Windows.Threading.DispatcherTimer
$look.Interval = [TimeSpan]::FromMilliseconds(60)
$look.Add_Tick({
  # A click anywhere else puts another window in front. Windows does not always tell this one.
  $front = [Win]::GetForegroundWindow()
  if ($front -eq $script:self) { $script:wasFront = $true }
  elseif ($script:wasFront -and $front -ne [IntPtr]::Zero) { Close-Window }
  if ($script:isClosing) { $look.Stop(); return }
  try { $text = [IO.File]::ReadAllText($script:file) } catch { return }
  if ($text -eq $script:seen) { return }
  # Half written: the next look has it whole.
  try { $answer = ConvertFrom-Json $text } catch { return }
  $script:seen = $text
  if ($answer.number -ne $script:number) { return }
  if ($answer.step -ne 'busy') { Set-Busy $false }
  if ($answer.step -eq 'failed') { Show-Note "Search failed: $($answer.error)" $script:bad }
  elseif (@($answer.hits).Count) { Show-Hits @($answer.hits) $answer.error }
  elseif ($answer.step -eq 'done') { Show-Note "No chat fits that. Try other words. $($answer.error)".Trim() $script:dim }
})

$win.Add_Loaded({
  if ($script:isCover) { return }
  # Where the tabs are, standing on the message box. In the app's window the chat ends at the
  # right edge, Side past the tabs, and the message box starts 93 above the bottom.
  $rect = New-Object Win+Rect
  $area = [System.Windows.SystemParameters]::WorkArea
  $scale = [System.Windows.PresentationSource]::FromVisual($win).CompositionTarget.TransformFromDevice
  $from = $area.TopLeft; $to = $area.BottomRight
  if ($script:under -ne [IntPtr]::Zero -and [Win]::DwmGetWindowAttribute($script:under, 9, [ref]$rect, 16) -eq 0 -and ($rect.R - $rect.L) -gt 300) {
    $from = $scale.Transform((New-Object System.Windows.Point($rect.L, $rect.T))); $to = $scale.Transform((New-Object System.Windows.Point($rect.R, $rect.B)))
  }
  # 20 is the empty margin on every side.
  $right, $bottom = $script:corner
  if ($null -eq $right) { $right = $to.X - $script:side; $bottom = $to.Y - 93 }
  $right = [Math]::Max($from.X + $script:wide + 10, $right)
  $bottom = [Math]::Max($from.Y + 200, $bottom)
  $win.Left = $right + 20 - $win.Width
  $win.Top = $bottom + 20 - $win.Height
  $script:most = [Math]::Max(100, [Math]::Min(430, $bottom - $from.Y - 60))
})
$win.Add_ContentRendered({
  if ($script:isCover) { return }
  $self = $script:self
  [void]$win.Activate()
  if ([Win]::GetForegroundWindow() -ne $self) {
    # Windows keeps a new window behind the one in use unless they share input.
    $p = [uint32]0
    $other = [Win]::GetWindowThreadProcessId([Win]::GetForegroundWindow(), [ref]$p); $mine = [Win]::GetCurrentThreadId()
    [void][Win]::AttachThreadInput($mine, $other, $true)
    [void][Win]::SetForegroundWindow($self)
    [void][Win]::AttachThreadInput($mine, $other, $false)
  }
  [void]$field.Focus(); [void][Windows.Input.Keyboard]::Focus($field)
  Send-Line @{ act = 'ready'; file = $script:file; hasKeyboard = ([Win]::GetForegroundWindow() -eq $self -and $field.IsKeyboardFocused) }
  $look.Start()
  # Only now is it drawn: started sooner, most of the 150 ms pass unseen.
  $win.BeginAnimation([Windows.Window]::OpacityProperty, (Get-Slide 1 150))
})
$win.Add_Closed({ [Windows.Threading.Dispatcher]::CurrentDispatcher.InvokeShutdown() })

# Everything that can be done before the click is.
$script:self = (New-Object System.Windows.Interop.WindowInteropHelper($win)).EnsureHandle()
$win.Content.Measure((New-Object System.Windows.Size(856, 522)))
$win.Content.Arrange((New-Object System.Windows.Rect(0, 0, 856, 522)))

function Get-Picture($left, $top, $wide, $high) {
  $shot = New-Object System.Drawing.Bitmap($wide, $high)
  $pen = [System.Drawing.Graphics]::FromImage($shot)
  $pen.CopyFromScreen($left, $top, 0, 0, $shot.Size)
  $pen.Dispose()
  $bits = $shot.GetHbitmap()
  $image = New-Object System.Windows.Controls.Image
  $image.Source = [System.Windows.Interop.Imaging]::CreateBitmapSourceFromHBitmap($bits, [IntPtr]::Zero, [System.Windows.Int32Rect]::Empty, [System.Windows.Media.Imaging.BitmapSizeOptions]::FromEmptyOptions())
  [void][Win]::DeleteObject($bits); $shot.Dispose()
  $image.Stretch = 'Fill'
  $image
}

# While the app changes chats it draws no tabs. A picture of them, taken just before, stands
# in their place until the new chat has its own. It never leaves this process.
function Show-Cover($told) {
  $rect = New-Object Win+Rect
  if ([Win]::DwmGetWindowAttribute([Win]::GetForegroundWindow(), 9, [ref]$rect, 16) -ne 0) { return $false }
  $dots = [System.Windows.Interop.HwndSource]::FromHwnd($script:self).CompositionTarget.TransformToDevice.M11
  $wide = [int](([double]$told.wide + 2) * $dots); $high = [int](36 * $dots)
  $right, $bottom = Get-Corner $told ($rect.R - [double]$told.side * $dots) ($rect.B - 93 * $dots) $dots
  $left = [int]($right - $dots) - $wide + [int](2 * $dots); $top = [int]$bottom - $high
  if ($wide -lt 50 -or $left -lt $rect.L -or $top -lt $rect.T) { return $false }
  $image = Get-Picture $left $top $wide $high
  $script:isCover = $true
  $win.Content = $image
  $win.Width = $wide / $dots; $win.Height = $high / $dots
  $win.Left = $left / $dots; $win.Top = $top / $dots
  # The pointer and the keyboard go to the app under it.
  $win.ShowActivated = $false
  [void][Win]::SetWindowLong($script:self, -20, ([Win]::GetWindowLong($script:self, -20) -bor 0x08000020))
  $win.Opacity = 1
  $win.Show()
  $true
}

$script:until = [DateTime]::UtcNow.AddSeconds(90)
$wait = New-Object System.Windows.Threading.DispatcherTimer
$wait.Interval = [TimeSpan]::FromMilliseconds(15)
$wait.Add_Tick({
  if ([DateTime]::UtcNow -gt $script:until) { $wait.Stop(); $win.Close(); return }
  if (-not [IO.File]::Exists($script:file)) { return }
  # Half written: the next look has it whole.
  try { $told = ConvertFrom-Json ([IO.File]::ReadAllText($script:file)) } catch { return }
  if ($told.act -eq 'cover' -and -not $script:isCover) {
    # Gone by then even if the new chat never says it has its tabs.
    $script:until = [DateTime]::UtcNow.AddMilliseconds(4500)
    # Opened at the same time: the app needs far longer to get to it than the picture takes.
    $isLink = "$($told.link)" -match '^claude://claude\.ai/epitaxy/local_[0-9a-fA-F-]+$'
    if ($isLink) { [Win]::Open($told.link) }
    try { $isOn = Show-Cover $told } catch { $isOn = $false }
    Send-Line @{ act = 'opened'; isOpened = ($isLink -and [Win]::DidOpen()) }
    if (-not $isOn) { $wait.Stop(); $win.Close() }
    return
  }
  if ($told.act -eq 'uncover') { $wait.Stop(); $win.Close(); return }
  if ($told.act -ne 'show') { return }
  $wait.Stop()
  $script:wide = [double]$told.wide; $script:side = [double]$told.side
  $script:under = [Win]::GetForegroundWindow()
  $win.Width = $script:wide + 40
  Set-Look ([bool]$told.isDark)
  # The pointer is read now: by the time the window is laid out it has moved on.
  $script:corner = $null
  $rect = New-Object Win+Rect
  if ([Win]::DwmGetWindowAttribute($script:under, 9, [ref]$rect, 16) -eq 0 -and ($rect.R - $rect.L) -gt 300) {
    $dots = [System.Windows.Interop.HwndSource]::FromHwnd($script:self).CompositionTarget.TransformToDevice.M11
    $script:corner = @(Get-Corner $told ($rect.R - $script:side * $dots) ($rect.B - 93 * $dots) $dots | ForEach-Object { $_ / $dots })
  }
  $win.Show()
})
# Windows is slow the first time, so both are done once now: a one-dot picture, thrown away,
# and a file that is not there, which opens nothing.
try { [void](Get-Picture 0 0 1 1) } catch { }
[Win]::Open((Join-Path ([IO.Path]::GetTempPath()) 'chat-tabs-not-there.txt'))
# Left by an earlier one that had the same number.
Remove-Item -LiteralPath $script:file -ErrorAction SilentlyContinue
$wait.Start()
Send-Line @{ act = 'warm'; file = $script:file }
try { [Windows.Threading.Dispatcher]::Run() } finally { Remove-Item -LiteralPath $script:file -ErrorAction SilentlyContinue }
