# PlatformIO extra script: flash the bootloader with a 40 MHz flash header, keep the firmware image at 80 MHz.
#
# The Arduino core ships only 80 MHz bootloaders. At 80 MHz the bootloader gets read errors on this board's flash with
# some firmware images: it rejects the firmware and retries (2.9.0 took 50 s to 3.5 min to start, and its update went
# back to 2.8.0). A 40 MHz header on the bootloader fixes that (CtrlWright Studio's "Repair bootloader" does the same).
# The firmware image itself must keep its 80 MHz header: with 40 MHz there (board_build.f_image) the firmware hangs
# when it first writes to the flash, so an update never confirms itself.
import hashlib
import os

Import("env")  # noqa: F821  (provided by PlatformIO)

FREQ_40M = 0x0


def image_length(data):
    """Length of the ESP image at the start of data (header, segments, checksum, optional SHA-256)."""
    if len(data) < 24 or data[0] != 0xE9:
        raise ValueError("not an ESP image")
    pos = 24
    for _ in range(data[1]):
        size = int.from_bytes(data[pos + 4:pos + 8], "little")
        pos += 8 + size
    pos += 16 - (pos % 16)          # padding, the checksum is the last byte of it
    if data[23] == 1:
        pos += 32
    return pos


def patch_bootloader(path):
    with open(path, "rb") as f:
        data = bytearray(f.read())
    if data[3] & 0x0F == FREQ_40M:
        return
    end = image_length(data)
    data[3] = (data[3] & 0xF0) | FREQ_40M
    if data[23] == 1:                # the appended SHA-256 covers the header too
        data[end - 32:end] = hashlib.sha256(bytes(data[:end - 32])).digest()
    with open(path, "wb") as f:
        f.write(data)
    print("bootloader.bin: flash header set to 40 MHz")


def before_upload(source, target, env):
    patch_bootloader(os.path.join(env.subst("$BUILD_DIR"), "bootloader.bin"))


# esptool rewrites the header of the image at 0x0 with --flash-freq: "keep" leaves the patched one alone.
flags = env.get("UPLOADERFLAGS", [])
for i, flag in enumerate(flags[:-1]):
    if flag in ("--flash-freq", "--flash_freq"):
        flags[i + 1] = "keep"
env.Replace(UPLOADERFLAGS=flags)
env.AddPreAction("upload", before_upload)
