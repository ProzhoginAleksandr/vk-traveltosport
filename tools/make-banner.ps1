# tools/make-banner.ps1
# Баннер мини-приложения TraveltoSport для каталога VK и фичеринга.
#
# Зачем скрипт, а не картинка: формы VK иногда требуют конкретный размер, и
# подгонять макет руками каждый раз дорого. Здесь размер — параметр, вся
# вёрстка считается от высоты, поэтому любой размер получается одной командой:
#
#   pwsh -File tools/make-banner.ps1 -Width 1360 -Height 600 -Out cover.png
#   pwsh -File tools/make-banner.ps1 -Width 1120 -Height 630 -Out snippet.png
#   pwsh -File tools/make-banner.ps1 -Width 1360 -Height 600 -Out no-logo.png -Logo none
#
# Палитра и шрифты взяты из самого приложения (src/styles/tokens.ts и запасной
# стек шрифтов Oswald → Impact из компонентов), чтобы баннер выглядел как
# продолжение продукта, а не как отдельная реклама.

[CmdletBinding()]
param(
  [int]    $Width  = 1360,
  [int]    $Height = 600,
  [string] $Out    = 'banner.png',
  # Путь к логотипу или 'none', если логотип на баннере не нужен.
  [string] $Logo   = 'src/assets/images/TTSlogoShare.png',
  # Где разместить логотип: bottom-right (по умолчанию) или top-left.
  [ValidateSet('bottom-right', 'top-left')]
  [string] $LogoPosition = 'bottom-right'
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

# --- Палитра приложения -----------------------------------------------------
$BG_TOP     = [System.Drawing.Color]::FromArgb(255, 11, 15, 20)    # #0B0F14
$BG_BOTTOM  = [System.Drawing.Color]::FromArgb(255, 21, 28, 38)    # #151C26
$ACCENT     = [System.Drawing.Color]::FromArgb(255, 76, 175, 80)   # #4CAF50 — акцент приложения
$AMBER      = [System.Drawing.Color]::FromArgb(255, 255, 152, 0)   # #FF9800 — предупреждение/акцент
$WHITE      = [System.Drawing.Color]::White
$WHITE_70   = [System.Drawing.Color]::FromArgb(178, 255, 255, 255)
$WHITE_55   = [System.Drawing.Color]::FromArgb(140, 255, 255, 255)

# Oswald в системе не установлен, приложение падает на Impact — берём ту же пару.
$HEAD_FONT  = 'Impact'
$BODY_FONT  = 'Segoe UI'

# Вся вёрстка считается от высоты: 600 px — эталонный макет.
$k = $Height / 600.0
$pad = [int](72 * $k)

$bmp = New-Object System.Drawing.Bitmap($Width, $Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode     = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic

# --- Хелперы ---------------------------------------------------------------
function New-RoundedPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

# Подобрать размер шрифта так, чтобы строка влезла в отведённую ширину.
function Measure-FitFont($graphics, [string]$text, [string]$family, [single]$startSize, [single]$maxWidth) {
  $size = $startSize
  while ($size -gt 8) {
    $font = New-Object System.Drawing.Font($family, $size, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
    $w = $graphics.MeasureString($text, $font).Width
    if ($w -le $maxWidth) { return $font }
    $font.Dispose()
    $size -= 2
  }
  return New-Object System.Drawing.Font($family, 8, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
}

# Строка с разрядкой: у GDI+ нет трекинга, поэтому рисуем по символу.
function Draw-TrackedString($graphics, [string]$text, $font, $brush, [single]$x, [single]$y, [single]$tracking) {
  [single]$cursor = $x
  foreach ($ch in $text.ToCharArray()) {
    $s = [string]$ch
    $graphics.DrawString($s, $font, $brush, [System.Drawing.PointF]::new($cursor, $y))
    $cursor += $graphics.MeasureString($s, $font).Width + $tracking
  }
}

# --- Фон -------------------------------------------------------------------
$bgRect = New-Object System.Drawing.Rectangle(0, 0, $Width, $Height)
$bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  $bgRect, $BG_TOP, $BG_BOTTOM, 65.0
)
$g.FillRectangle($bgBrush, $bgRect)
$bgBrush.Dispose()

# Диагональная светлая полоса — глубина фона без картинок.
$bandPath = New-Object System.Drawing.Drawing2D.GraphicsPath
$bandPath.AddPolygon(@(
  [System.Drawing.PointF]::new($Width * 0.52, 0),
  [System.Drawing.PointF]::new($Width * 0.72, 0),
  [System.Drawing.PointF]::new($Width * 0.34, $Height),
  [System.Drawing.PointF]::new($Width * 0.14, $Height)
))
$bandBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(14, 255, 255, 255))
$g.FillPath($bandBrush, $bandPath)
$bandBrush.Dispose()
$bandPath.Dispose()

# --- Маршрут: восходящая линия с километровыми точками (правая половина) ---
$routeX0 = [single]($Width * 0.60)
$routeX1 = [single]($Width * 0.94)
$routeY0 = [single]($Height * 0.78)
$routeY1 = [single]($Height * 0.24)

$routePath = New-Object System.Drawing.Drawing2D.GraphicsPath
$routePath.AddBezier(
  [System.Drawing.PointF]::new($routeX0, $routeY0),
  [System.Drawing.PointF]::new($routeX0 + ($routeX1 - $routeX0) * 0.35, $routeY0 - ($routeY0 - $routeY1) * 0.06),
  [System.Drawing.PointF]::new($routeX0 + ($routeX1 - $routeX0) * 0.62, $routeY1 + ($routeY0 - $routeY1) * 0.30),
  [System.Drawing.PointF]::new($routeX1, $routeY1)
)

# Свечение: та же линия несколько раз с падающей прозрачностью.
foreach ($glow in @(@{ w = 26; a = 22 }, @{ w = 18; a = 34 }, @{ w = 11; a = 48 })) {
  $pen = New-Object System.Drawing.Pen(
    [System.Drawing.Color]::FromArgb($glow.a, $ACCENT), ([single]($glow.w * $k))
  )
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawPath($pen, $routePath)
  $pen.Dispose()
}

$linePen = New-Object System.Drawing.Pen($ACCENT, ([single](4 * $k)))
$linePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
$linePen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
$linePen.DashPattern = @(3.2, 1.8)
$g.DrawPath($linePen, $routePath)
$linePen.Dispose()

# Точки-отметки: старт, середина, финиш.
$points = @(
  @{ x = $routeX0;                                               y = $routeY0; r = 9;  c = $AMBER },
  @{ x = ($routeX0 + ($routeX1 - $routeX0) * 0.55);              y = ($routeY0 + ($routeY1 - $routeY0) * 0.42); r = 11; c = $WHITE },
  @{ x = $routeX1;                                               y = $routeY1; r = 13; c = $ACCENT }
)
foreach ($p in $points) {
  $r = [single]($p.r * $k * 1.9)
  $halo = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(38, $p.c))
  $g.FillEllipse($halo, [single]($p.x - $r), [single]($p.y - $r), [single]($r * 2), [single]($r * 2))
  $halo.Dispose()

  $dot = New-Object System.Drawing.SolidBrush($p.c)
  $dr = [single]($p.r * $k)
  $g.FillEllipse($dot, [single]($p.x - $dr), [single]($p.y - $dr), [single]($dr * 2), [single]($dr * 2))
  $dot.Dispose()
}
$routePath.Dispose()

# --- Текст -----------------------------------------------------------------
$textWidth = [single]($Width * 0.56)
$cursorY = [single]($pad * 1.05)

$eyebrow = 'БЕГ · ПОДГОТОВКА К ЗАБЕГУ'
$eyebrowFont = New-Object System.Drawing.Font($BODY_FONT, ([single](21 * $k)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$eyebrowBrush = New-Object System.Drawing.SolidBrush($ACCENT)
Draw-TrackedString $g $eyebrow $eyebrowFont $eyebrowBrush ([single]$pad) $cursorY ([single](2.4 * $k))
$cursorY += $g.MeasureString($eyebrow, $eyebrowFont).Height + (26 * $k)
$eyebrowFont.Dispose(); $eyebrowBrush.Dispose()

# Заголовок: две строки одного размера. Размер ищем отдельно для каждой строки
# и берём меньший — иначе на узких размерах строки получают разную высоту и
# заголовок выглядит рассыпанным.
$headLines = @('ПЛАН ПОДГОТОВКИ', 'К ЗАБЕГУ')
$headSize = [single](88 * $k)
foreach ($line in $headLines) {
  $probe = Measure-FitFont $g $line $HEAD_FONT $headSize $textWidth
  if ($probe.Size -lt $headSize) { $headSize = [single]$probe.Size }
  $probe.Dispose()
}
$headFont = New-Object System.Drawing.Font($HEAD_FONT, $headSize, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
foreach ($line in $headLines) {
  $brush = New-Object System.Drawing.SolidBrush($WHITE)
  $g.DrawString($line, $headFont, $brush, [System.Drawing.PointF]::new([single]$pad, $cursorY))
  $cursorY += $g.MeasureString($line, $headFont).Height * 0.86
  $brush.Dispose()
}
$headFont.Dispose()
$cursorY += 18 * $k

# Подзаголовок.
$subLines = @(
  'Темп и пульсовые зоны, дневник пробежек,',
  'готовый план по неделям и импорт GPX/TCX.'
)
$subFont = New-Object System.Drawing.Font($BODY_FONT, ([single](25 * $k)), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$subBrush = New-Object System.Drawing.SolidBrush($WHITE_70)
foreach ($line in $subLines) {
  $g.DrawString($line, $subFont, $subBrush, [System.Drawing.PointF]::new([single]$pad, $cursorY))
  $cursorY += $g.MeasureString($line, $subFont).Height * 0.94
}
$subFont.Dispose(); $subBrush.Dispose()
$cursorY += 22 * $k

# Чипы: короткие обещания, которые видно с телефона.
$chips = @('12 недель', 'Темп и зоны', 'VO₂max')
$chipFont = New-Object System.Drawing.Font($BODY_FONT, ([single](19 * $k)), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$chipTextBrush = New-Object System.Drawing.SolidBrush($WHITE)
$chipLineBrush = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(120, $ACCENT), ([single](1.6 * $k)))
$chipFill = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(26, $ACCENT))
$chipX = [single]$pad
$chipH = [single](42 * $k)
foreach ($chip in $chips) {
  $w = [single]($g.MeasureString($chip, $chipFont).Width + (34 * $k))
  $path = New-RoundedPath $chipX $cursorY $w $chipH ([single](21 * $k))
  $g.FillPath($chipFill, $path)
  $g.DrawPath($chipLineBrush, $path)
  $g.DrawString($chip, $chipFont, $chipTextBrush, [System.Drawing.PointF]::new([single]($chipX + 17 * $k), [single]($cursorY + 9 * $k)))
  $path.Dispose()
  $chipX += $w + (12 * $k)
}
$chipFont.Dispose(); $chipTextBrush.Dispose(); $chipLineBrush.Dispose(); $chipFill.Dispose()

# --- Нижняя строка: что получает пользователь и где запускать --------------
$footFont = New-Object System.Drawing.Font($BODY_FONT, ([single](20 * $k)), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$footBrush = New-Object System.Drawing.SolidBrush($WHITE_55)
$g.DrawString('Бесплатно · без регистрации и установки', $footFont, $footBrush, [System.Drawing.PointF]::new([single]$pad, [single]($Height - $pad - ($g.MeasureString('Бесплатно', $footFont).Height))))
$footFont.Dispose(); $footBrush.Dispose()

# --- Логотип ---------------------------------------------------------------
if ($Logo -ne 'none') {
  # Путь по умолчанию задан от корня проекта, но скрипт может запускаться
  # откуда угодно — поэтому относительный путь считаем от папки скрипта.
  $logoPath = $Logo
  if (-not [System.IO.Path]::IsPathRooted($logoPath)) {
    $logoPath = Join-Path (Split-Path -Parent $PSScriptRoot) $logoPath
  }
  if (Test-Path $logoPath) {
  $logoImg = [System.Drawing.Image]::FromFile($logoPath)
  $targetH = [single](56 * $k)
  $targetW = [single]($logoImg.Width * ($targetH / $logoImg.Height))
  if ($LogoPosition -eq 'top-left') {
    $lx = [single]$pad
    $ly = [single]($pad * 0.35)
  } else {
    $lx = [single]($Width - $pad - $targetW)
    $ly = [single]($Height - $pad * 0.85 - $targetH)
  }
  $g.DrawImage($logoImg, [single]$lx, [single]$ly, $targetW, $targetH)
  $logoImg.Dispose()
  } else {
    Write-Warning ("Логотип не найден: " + $logoPath)
  }
}

# --- Сохранение ------------------------------------------------------------
$outPath = [System.IO.Path]::GetFullPath($Out)
$outDir = [System.IO.Path]::GetDirectoryName($outPath)
if ($outDir -and -not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }
$bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)

$g.Dispose()
$bmp.Dispose()

Write-Output ("Готово: " + $outPath + "  (" + $Width + "x" + $Height + ")")
