using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Centrix.PrintAgent.Services
{
    /// <summary>
    /// Classic Bluetooth (SPP/RFCOMM) receipt printers for Windows tills.
    /// Uses the Windows Bluetooth stack; no extra NuGet packages.
    /// </summary>
    public sealed class BluetoothPrinterService
    {
        public const string PrinterNamePrefix = "Bluetooth: ";
        private static readonly Guid SerialPortServiceClassId =
            new Guid("00001101-0000-1000-8000-00805F9B34FB");
        private static readonly object Gate = new object();

        private readonly string _settingsPath;

        public BluetoothPrinterService()
        {
            var dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                "Centrix",
                "PrintAgent");
            Directory.CreateDirectory(dir);
            _settingsPath = Path.Combine(dir, "bluetooth-printer.json");
        }

        public bool IsAvailable()
        {
            try
            {
                var radioParams = new BLUETOOTH_FIND_RADIO_PARAMS();
                radioParams.dwSize = Marshal.SizeOf(typeof(BLUETOOTH_FIND_RADIO_PARAMS));
                IntPtr radio;
                var find = BluetoothFindFirstRadio(ref radioParams, out radio);
                if (find == IntPtr.Zero)
                {
                    return false;
                }

                BluetoothFindRadioClose(find);
                if (radio != IntPtr.Zero)
                {
                    CloseHandle(radio);
                }

                return true;
            }
            catch
            {
                return false;
            }
        }

        public IList<BluetoothDeviceInfoDto> ListDevices(bool scan)
        {
            var devices = new List<BluetoothDeviceInfoDto>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var search = new BLUETOOTH_DEVICE_SEARCH_PARAMS();
            search.dwSize = Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_SEARCH_PARAMS));
            search.fReturnAuthenticated = true;
            search.fReturnRemembered = true;
            search.fReturnUnknown = scan;
            search.fReturnConnected = true;
            search.fIssueInquiry = scan;
            search.cTimeoutMultiplier = scan ? (byte)8 : (byte)1;
            search.hRadio = IntPtr.Zero;

            var info = new BLUETOOTH_DEVICE_INFO();
            info.dwSize = Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO));
            var find = BluetoothFindFirstDevice(ref search, ref info);
            if (find == IntPtr.Zero)
            {
                return devices;
            }

            try
            {
                while (true)
                {
                    var dto = ToDto(info);
                    if (!String.IsNullOrWhiteSpace(dto.Address) && seen.Add(dto.Address))
                    {
                        devices.Add(dto);
                    }

                    info = new BLUETOOTH_DEVICE_INFO();
                    info.dwSize = Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO));
                    if (!BluetoothFindNextDevice(find, ref info))
                    {
                        break;
                    }
                }
            }
            finally
            {
                BluetoothFindDeviceClose(find);
            }

            devices.Sort(delegate(BluetoothDeviceInfoDto a, BluetoothDeviceInfoDto b)
            {
                return String.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
            });
            return devices;
        }

        public BluetoothPrinterSettings LoadSettings()
        {
            try
            {
                if (!File.Exists(_settingsPath))
                {
                    return BluetoothPrinterSettings.Empty();
                }

                var json = File.ReadAllText(_settingsPath, Encoding.UTF8);
                var serializer = new System.Web.Script.Serialization.JavaScriptSerializer();
                var data = serializer.Deserialize<Dictionary<string, object>>(json);
                if (data == null)
                {
                    return BluetoothPrinterSettings.Empty();
                }

                var settings = BluetoothPrinterSettings.Empty();
                settings.Address = GetString(data, "address");
                settings.Name = GetString(data, "name");
                settings.PaperWidthMm = GetInt(data, "paper_width_mm", 80);
                settings.PrintableDots = GetInt(data, "printable_dots", settings.PaperWidthMm <= 58 ? 384 : 576);
                return settings;
            }
            catch
            {
                return BluetoothPrinterSettings.Empty();
            }
        }

        public BluetoothPrinterSettings SaveSettings(string address, string name, int paperWidthMm)
        {
            return SaveSettings(address, name, paperWidthMm, 0);
        }

        public BluetoothPrinterSettings SaveSettings(string address, string name, int paperWidthMm, int printableDots)
        {
            var settings = BluetoothPrinterSettings.Empty();
            settings.Address = NormalizeAddress(address);
            settings.Name = String.IsNullOrWhiteSpace(name) ? settings.Address : name.Trim();
            settings.PaperWidthMm = paperWidthMm <= 58 ? 58 : 80;
            if (printableDots == 384 || printableDots == 512 || printableDots == 576)
            {
                settings.PrintableDots = printableDots;
            }
            else
            {
                settings.PrintableDots = settings.PaperWidthMm <= 58 ? 384 : 576;
            }
            var serializer = new System.Web.Script.Serialization.JavaScriptSerializer();
            var payload = new Dictionary<string, object>
            {
                { "address", settings.Address },
                { "name", settings.Name },
                { "paper_width_mm", settings.PaperWidthMm },
                { "printable_dots", settings.PrintableDots }
            };
            File.WriteAllText(_settingsPath, serializer.Serialize(payload), new UTF8Encoding(false));
            return settings;
        }

        public void Forget()
        {
            if (File.Exists(_settingsPath))
            {
                File.Delete(_settingsPath);
            }
        }

        public static bool IsBluetoothPrinterName(string printerName)
        {
            return !String.IsNullOrWhiteSpace(printerName)
                && printerName.StartsWith(PrinterNamePrefix, StringComparison.OrdinalIgnoreCase);
        }

        public static string FormatPrinterName(BluetoothPrinterSettings settings)
        {
            if (settings == null || String.IsNullOrWhiteSpace(settings.Address))
            {
                return null;
            }

            return PrinterNamePrefix + (String.IsNullOrWhiteSpace(settings.Name) ? settings.Address : settings.Name)
                + " (" + settings.Address + ")";
        }

        public void PrintTestPage()
        {
            var settings = RequireSettings();
            var payload = BuildTestTicket(settings);
            WriteBytes(settings.Address, payload);
        }

        public void PrintPng(string pngPath)
        {
            var settings = RequireSettings();
            if (!File.Exists(pngPath))
            {
                throw new InvalidOperationException("Receipt image was not rendered for Bluetooth printing.");
            }

            using (var bitmap = new Bitmap(pngPath))
            {
                var payload = EscPosRaster.FromBitmap(bitmap, settings.PrintableDots);
                WriteBytes(settings.Address, payload);
            }
        }

        private BluetoothPrinterSettings RequireSettings()
        {
            var settings = LoadSettings();
            if (String.IsNullOrWhiteSpace(settings.Address))
            {
                throw new InvalidOperationException(
                    "Select a Bluetooth printer in Local printing before printing over Bluetooth.");
            }

            return settings;
        }

        private static byte[] BuildTestTicket(BluetoothPrinterSettings settings)
        {
            var encoding = Encoding.GetEncoding(437);
            using (var stream = new MemoryStream())
            {
                stream.WriteByte(0x1B);
                stream.WriteByte(0x40);
                stream.WriteByte(0x1B);
                stream.WriteByte(0x61);
                stream.WriteByte(0x01);
                var title = encoding.GetBytes("Centrix ERP\nPrinter test\n");
                stream.Write(title, 0, title.Length);
                var detail = encoding.GetBytes(
                    settings.PaperWidthMm + " mm paper / " + settings.PrintableDots + " dots\n\n\n");
                stream.Write(detail, 0, detail.Length);
                stream.WriteByte(0x1D);
                stream.WriteByte(0x56);
                stream.WriteByte(0x00);
                return stream.ToArray();
            }
        }

        private void WriteBytes(string address, byte[] payload)
        {
            lock (Gate)
            {
                EnsureWinsock();
                TryEnableSerialPortService(address);

                Exception lastError = null;
                if (TryWriteBytes(address, payload, true, 0, out lastError))
                {
                    return;
                }

                if (TryWriteBytes(address, payload, false, 1, out lastError))
                {
                    return;
                }

                throw lastError ?? new InvalidOperationException(
                    "Could not connect to Bluetooth printer " + address +
                    ". Pair it in Windows Bluetooth settings, turn it on, and try again.");
            }
        }

        private static bool TryWriteBytes(
            string address,
            byte[] payload,
            bool useSerialPortUuid,
            uint rfcommChannel,
            out Exception error)
        {
            error = null;
            var socketHandle = socket(AF_BTH, SOCK_STREAM, BTHPROTO_RFCOMM);
            if (socketHandle == INVALID_SOCKET)
            {
                error = new InvalidOperationException("Could not open a Bluetooth socket.");
                return false;
            }

            try
            {
                var addr = new SOCKADDR_BTH();
                addr.addressFamily = AF_BTH;
                addr.btAddr = ParseAddress(address);
                if (useSerialPortUuid)
                {
                    addr.serviceClassId = SerialPortServiceClassId;
                    addr.port = 0;
                }
                else
                {
                    addr.serviceClassId = Guid.Empty;
                    addr.port = rfcommChannel;
                }

                var addrBytes = SockAddrToBytes(addr);
                if (!ConnectWithTimeout(socketHandle, addrBytes, 8000))
                {
                    error = new InvalidOperationException(
                        "Could not connect to Bluetooth printer " + address +
                        " (Winsock " + WSAGetLastError() + "). " +
                        "Pair it in Windows Bluetooth settings, turn it on, and try again." +
                        (Environment.UserInteractive
                            ? ""
                            : " If the Print Agent is running as a Windows service, set Log On to the till user who paired the printer."));
                    return false;
                }

                var offset = 0;
                while (offset < payload.Length)
                {
                    var remaining = payload.Length - offset;
                    var chunk = payload;
                    if (offset != 0)
                    {
                        chunk = new byte[remaining];
                        Buffer.BlockCopy(payload, offset, chunk, 0, remaining);
                    }

                    var sent = send(socketHandle, chunk, remaining, 0);
                    if (sent <= 0)
                    {
                        error = new InvalidOperationException(
                            "Bluetooth printer write failed (Winsock " + WSAGetLastError() + ").");
                        return false;
                    }

                    offset += sent;
                }

                Thread.Sleep(250);
                return true;
            }
            catch (Exception ex)
            {
                error = ex;
                return false;
            }
            finally
            {
                closesocket(socketHandle);
            }
        }

        private static bool ConnectWithTimeout(IntPtr socketHandle, byte[] addrBytes, int timeoutMs)
        {
            var nonBlocking = 1;
            ioctlsocket(socketHandle, FIONBIO, ref nonBlocking);
            var result = connect(socketHandle, addrBytes, addrBytes.Length);
            if (result == 0)
            {
                nonBlocking = 0;
                ioctlsocket(socketHandle, FIONBIO, ref nonBlocking);
                return true;
            }

            var last = WSAGetLastError();
            if (last != WSAEWOULDBLOCK && last != WSAEINPROGRESS)
            {
                return false;
            }

            var writeSet = new FdSet();
            writeSet.fd_count = 1;
            writeSet.fd_array = socketHandle;
            var exceptSet = new FdSet();
            exceptSet.fd_count = 1;
            exceptSet.fd_array = socketHandle;
            var timeout = new TimeValue();
            timeout.tv_sec = timeoutMs / 1000;
            timeout.tv_usec = (timeoutMs % 1000) * 1000;
            var selected = select(0, IntPtr.Zero, ref writeSet, ref exceptSet, ref timeout);
            nonBlocking = 0;
            ioctlsocket(socketHandle, FIONBIO, ref nonBlocking);
            if (selected <= 0 || exceptSet.fd_count > 0)
            {
                return false;
            }

            return writeSet.fd_count > 0;
        }

        private static void TryEnableSerialPortService(string address)
        {
            IntPtr radio = IntPtr.Zero;
            IntPtr find = IntPtr.Zero;
            try
            {
                var radioParams = new BLUETOOTH_FIND_RADIO_PARAMS();
                radioParams.dwSize = Marshal.SizeOf(typeof(BLUETOOTH_FIND_RADIO_PARAMS));
                find = BluetoothFindFirstRadio(ref radioParams, out radio);
                if (find == IntPtr.Zero || radio == IntPtr.Zero)
                {
                    return;
                }

                var info = new BLUETOOTH_DEVICE_INFO();
                info.dwSize = Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO));
                info.Address = ParseAddress(address);
                if (BluetoothGetDeviceInfo(radio, ref info) != 0)
                {
                    return;
                }

                var serviceId = SerialPortServiceClassId;
                BluetoothSetServiceState(radio, ref info, ref serviceId, BLUETOOTH_SERVICE_ENABLE);
            }
            catch
            {
                // Pairing UI can still enable SPP; connect will report the real error.
            }
            finally
            {
                if (find != IntPtr.Zero)
                {
                    BluetoothFindRadioClose(find);
                }

                if (radio != IntPtr.Zero)
                {
                    CloseHandle(radio);
                }
            }
        }

        private static BluetoothDeviceInfoDto ToDto(BLUETOOTH_DEVICE_INFO info)
        {
            var dto = new BluetoothDeviceInfoDto();
            dto.Address = FormatAddress(info.Address);
            dto.Name = String.IsNullOrWhiteSpace(info.szName) ? dto.Address : info.szName.Trim();
            dto.Paired = info.fAuthenticated || info.fRemembered;
            dto.Connected = info.fConnected;
            dto.PrinterName = PrinterNamePrefix + dto.Name + " (" + dto.Address + ")";
            return dto;
        }

        public static string NormalizeAddress(string address)
        {
            if (String.IsNullOrWhiteSpace(address))
            {
                return "";
            }

            var hex = new StringBuilder();
            foreach (var ch in address)
            {
                if (Uri.IsHexDigit(ch))
                {
                    hex.Append(Char.ToUpperInvariant(ch));
                }
            }

            if (hex.Length != 12)
            {
                throw new InvalidOperationException("Bluetooth address must be 12 hex digits.");
            }

            return FormatAddress(ParseAddress(hex.ToString()));
        }

        public static string FormatAddress(ulong address)
        {
            return String.Format(
                "{0:X2}:{1:X2}:{2:X2}:{3:X2}:{4:X2}:{5:X2}",
                (address >> 40) & 0xFF,
                (address >> 32) & 0xFF,
                (address >> 24) & 0xFF,
                (address >> 16) & 0xFF,
                (address >> 8) & 0xFF,
                address & 0xFF);
        }

        public static ulong ParseAddress(string address)
        {
            var hex = NormalizeHex(address);
            return Convert.ToUInt64(hex, 16);
        }

        private static string NormalizeHex(string address)
        {
            var hex = new StringBuilder();
            foreach (var ch in address ?? "")
            {
                if (Uri.IsHexDigit(ch))
                {
                    hex.Append(ch);
                }
            }

            if (hex.Length != 12)
            {
                throw new InvalidOperationException("Bluetooth address must be 12 hex digits.");
            }

            return hex.ToString();
        }

        private static string GetString(IDictionary<string, object> data, string key)
        {
            object value;
            return data.TryGetValue(key, out value) && value != null ? Convert.ToString(value) : "";
        }

        private static int GetInt(IDictionary<string, object> data, string key, int fallback)
        {
            object value;
            int parsed;
            return data.TryGetValue(key, out value) && Int32.TryParse(Convert.ToString(value), out parsed)
                ? parsed
                : fallback;
        }

        private static bool _winsockReady;
        private static void EnsureWinsock()
        {
            if (_winsockReady)
            {
                return;
            }

            var data = new WSAData();
            var result = WSAStartup(0x0202, out data);
            if (result != 0)
            {
                throw new InvalidOperationException("Windows sockets failed to start for Bluetooth printing.");
            }

            _winsockReady = true;
        }

        private static byte[] SockAddrToBytes(SOCKADDR_BTH addr)
        {
            var size = Marshal.SizeOf(typeof(SOCKADDR_BTH));
            var bytes = new byte[size];
            var ptr = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(addr, ptr, false);
                Marshal.Copy(ptr, bytes, 0, size);
            }
            finally
            {
                Marshal.FreeHGlobal(ptr);
            }

            return bytes;
        }

        private const int AF_BTH = 32;
        private const int SOCK_STREAM = 1;
        private const int BTHPROTO_RFCOMM = 3;
        private const int FIONBIO = -2147195266;
        private const int WSAEWOULDBLOCK = 10035;
        private const int WSAEINPROGRESS = 10036;
        private const uint BLUETOOTH_SERVICE_ENABLE = 0x01;
        private static readonly IntPtr INVALID_SOCKET = new IntPtr(-1);

        [DllImport("bthprops.cpl", SetLastError = true)]
        private static extern IntPtr BluetoothFindFirstRadio(
            ref BLUETOOTH_FIND_RADIO_PARAMS pbtfrp,
            out IntPtr phRadio);

        [DllImport("bthprops.cpl", SetLastError = true)]
        private static extern bool BluetoothFindRadioClose(IntPtr hFind);

        [DllImport("bthprops.cpl", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr BluetoothFindFirstDevice(
            ref BLUETOOTH_DEVICE_SEARCH_PARAMS pbtsp,
            ref BLUETOOTH_DEVICE_INFO pbtdi);

        [DllImport("bthprops.cpl", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool BluetoothFindNextDevice(IntPtr hFind, ref BLUETOOTH_DEVICE_INFO pbtdi);

        [DllImport("bthprops.cpl", SetLastError = true)]
        private static extern bool BluetoothFindDeviceClose(IntPtr hFind);

        [DllImport("bthprops.cpl", SetLastError = true)]
        private static extern uint BluetoothGetDeviceInfo(IntPtr hRadio, ref BLUETOOTH_DEVICE_INFO pbtdi);

        [DllImport("bthprops.cpl", SetLastError = true)]
        private static extern uint BluetoothSetServiceState(
            IntPtr hRadio,
            ref BLUETOOTH_DEVICE_INFO pbtdi,
            ref Guid pGuidService,
            uint dwServiceFlags);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("ws2_32.dll", SetLastError = true)]
        private static extern int WSAStartup(short wVersionRequested, out WSAData lpWSAData);

        [DllImport("ws2_32.dll", SetLastError = true)]
        private static extern IntPtr socket(int af, int type, int protocol);

        [DllImport("ws2_32.dll", SetLastError = true)]
        private static extern int connect(IntPtr s, byte[] name, int namelen);

        [DllImport("ws2_32.dll", SetLastError = true)]
        private static extern int send(IntPtr s, byte[] buf, int len, int flags);

        [DllImport("ws2_32.dll", SetLastError = true)]
        private static extern int closesocket(IntPtr s);

        [DllImport("ws2_32.dll", SetLastError = true)]
        private static extern int WSAGetLastError();

        [DllImport("ws2_32.dll", SetLastError = true)]
        private static extern int ioctlsocket(IntPtr s, int cmd, ref int argp);

        [DllImport("ws2_32.dll", SetLastError = true)]
        private static extern int select(int nfds, IntPtr readfds, ref FdSet writefds, ref FdSet exceptfds, ref TimeValue timeout);

        [StructLayout(LayoutKind.Sequential)]
        private struct BLUETOOTH_FIND_RADIO_PARAMS
        {
            public int dwSize;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BLUETOOTH_DEVICE_SEARCH_PARAMS
        {
            public int dwSize;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fReturnAuthenticated;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fReturnRemembered;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fReturnUnknown;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fReturnConnected;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fIssueInquiry;
            public byte cTimeoutMultiplier;
            public IntPtr hRadio;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct BLUETOOTH_DEVICE_INFO
        {
            public int dwSize;
            public ulong Address;
            public uint ulClassofDevice;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fConnected;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fRemembered;
            [MarshalAs(UnmanagedType.Bool)]
            public bool fAuthenticated;
            public SYSTEMTIME stLastSeen;
            public SYSTEMTIME stLastUsed;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 248)]
            public string szName;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SYSTEMTIME
        {
            public ushort wYear;
            public ushort wMonth;
            public ushort wDayOfWeek;
            public ushort wDay;
            public ushort wHour;
            public ushort wMinute;
            public ushort wSecond;
            public ushort wMilliseconds;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct SOCKADDR_BTH
        {
            public ushort addressFamily;
            public ulong btAddr;
            public Guid serviceClassId;
            public uint port;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct TimeValue
        {
            public int tv_sec;
            public int tv_usec;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct FdSet
        {
            public uint fd_count;
            public IntPtr fd_array;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
        private struct WSAData
        {
            public short wVersion;
            public short wHighVersion;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 257)]
            public string szDescription;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 129)]
            public string szSystemStatus;
            public short iMaxSockets;
            public short iMaxUdpDg;
            public IntPtr lpVendorInfo;
        }
    }

    public sealed class BluetoothDeviceInfoDto
    {
        public string Address;
        public string Name;
        public bool Paired;
        public bool Connected;
        public string PrinterName;
    }

    public sealed class BluetoothPrinterSettings
    {
        public string Address;
        public string Name;
        public int PaperWidthMm;
        public int PrintableDots;

        public static BluetoothPrinterSettings Empty()
        {
            var settings = new BluetoothPrinterSettings();
            settings.Address = "";
            settings.Name = "";
            settings.PaperWidthMm = 80;
            settings.PrintableDots = 576;
            return settings;
        }
    }

    internal static class EscPosRaster
    {
        public static byte[] FromBitmap(Bitmap source, int widthDots)
        {
            var width = Math.Max(8, widthDots - (widthDots % 8));
            var height = Math.Max(1, (int)Math.Round(source.Height * (width / (double)source.Width)));
            using (var resized = new Bitmap(width, height, PixelFormat.Format24bppRgb))
            using (var graphics = Graphics.FromImage(resized))
            {
                graphics.Clear(Color.White);
                graphics.DrawImage(source, 0, 0, width, height);
                var bytesPerRow = width / 8;
                using (var stream = new MemoryStream())
                {
                    stream.WriteByte(0x1B);
                    stream.WriteByte(0x40);
                    const int bandHeight = 256;
                    for (var top = 0; top < height; top += bandHeight)
                    {
                        var slice = Math.Min(bandHeight, height - top);
                        var raster = new byte[bytesPerRow * slice];
                        for (var y = 0; y < slice; y++)
                        {
                            for (var x = 0; x < width; x++)
                            {
                                var pixel = resized.GetPixel(x, top + y);
                                var luminance = (pixel.R * 299 + pixel.G * 587 + pixel.B * 114) / 1000;
                                if (luminance < 160)
                                {
                                    raster[y * bytesPerRow + (x / 8)] |= (byte)(0x80 >> (x % 8));
                                }
                            }
                        }

                        stream.WriteByte(0x1D);
                        stream.WriteByte(0x76);
                        stream.WriteByte(0x30);
                        stream.WriteByte(0x00);
                        stream.WriteByte((byte)(bytesPerRow & 0xFF));
                        stream.WriteByte((byte)((bytesPerRow >> 8) & 0xFF));
                        stream.WriteByte((byte)(slice & 0xFF));
                        stream.WriteByte((byte)((slice >> 8) & 0xFF));
                        stream.Write(raster, 0, raster.Length);
                    }

                    stream.WriteByte(0x0A);
                    stream.WriteByte(0x0A);
                    stream.WriteByte(0x0A);
                    stream.WriteByte(0x1D);
                    stream.WriteByte(0x56);
                    stream.WriteByte(0x00);
                    return stream.ToArray();
                }
            }
        }
    }
}
